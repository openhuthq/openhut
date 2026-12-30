import pLimit, { type LimitFunction } from 'p-limit'
import { threadService } from '../../server/threads/thread-service.ts'
import { sql, type Selectable } from 'kysely'
import * as z from 'zod'
import type { Deleted } from '@openhut/common/api.ts'
import { CONNECTION_TITLES, KEYED_KINDS, SIGN_IN_KINDS, type Connection, type ConnectionKind, type ConnectionStatus, type ConnectionTool, type CreateConnection, type ReconnectConnection } from '@openhut/common/connections/connection.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, listen, log } from '../../server/platform/events.ts'
import { deleted } from '../../server/platform/responses.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { newId, unseal } from '../../server/platform/secrets.ts'
import type { Connector, ConnectorContext, ToolSpec } from '../../server/integrations/connector.ts'
import { betterstack } from '../../server/integrations/betterstack/betterstack.ts'
import { clickhouse } from '../../server/integrations/clickhouse/clickhouse.ts'
import { convex } from '../../server/integrations/convex/convex.ts'
import { broker } from './broker.ts'
import { github } from '../github/broker.ts'
import { google } from './google.ts'
import { MCP_SERVERS, mcp } from '../../server/integrations/mcp/mcp.ts'
import { postgres } from '../../server/integrations/postgres/postgres.ts'
import { isAdmin, type Caller } from '../../server/team/identity.ts'
import { PROVIDERS } from '@openhut/common/models/provider.ts'
import { providers } from '../models/providers/index.ts'
import { settings } from '../../server/platform/settings.ts'
import { connectionRecords, type Secret } from './connection-records.ts'
import { redact, redactValues } from './redact.ts'
import { permissions } from '../../server/permissions/permissions.ts'
import { asks } from '../../core/asks.ts'
import { routineService } from '../inbox/routines.ts'
import { plugins } from '../../core/plugins.ts'
import { labelOf } from '../../server/threads/work.ts'
import { roster } from '../../server/team/people.ts'

const COLUMNS = ['id', 'kind', 'name', 'account', 'sign_in', 'owner_id', 'created_at', 'reconnected_at'] as const
const REPEATED = 3
const RECENT_MS = 24 * 60 * 60_000
const SIGNED_OUT = /expired|revoked|signed (you )?out|sign in again|reconnect|invalid_grant|unauthori[sz]ed|\b401\b|authentication failed|bad credentials|invalid (api )?(key|token)|login rejected/i
const MAX_REPLY = 64_000
const PER_BOT_CONNECTION = 4
const TOOLS_FRESH_MS = 5 * 60_000
const lines = new Map<string, LimitFunction>()
const queues = new Map<string, Promise<unknown>>()
const DISCOVERY = /schema|describe|find|search/i
const toolCache = new Map<string, { at: number; tools: ToolSpec[] }>()
const actionCache = new Map<string, Map<string, ToolSpec>>()
const JOURNAL = 100
const JOURNAL_TEXT = 4000
const journal = new Map<string, ConnectionCall[]>()
const down = new Map<string, string>()
const flagged = new Set<string>()
const redirectUrl = (): string => broker.redirectUrl()
const CONNECTORS: Record<ConnectionKind, Connector> = {
  postgres: postgres.connector,
  clickhouse: clickhouse.connector,
  betterstack: betterstack.connector,
  convex: convex.connector,
  posthog: mcp.connector({ url: MCP_SERVERS.posthog, redirectUrl }),
  linear: mcp.connector({ url: MCP_SERVERS.linear, redirectUrl }),
  composio: mcp.connector({ url: MCP_SERVERS.composio, redirectUrl, hide: ['COMPOSIO_REMOTE_BASH_TOOL', 'COMPOSIO_REMOTE_WORKBENCH', 'COMPOSIO_MANAGE_SKILL', 'COMPOSIO_SEARCH_SKILLS', 'COMPOSIO_USE_SKILL', 'COMPOSIO_SUBMIT_FEEDBACK'] }),
  github: github.connector,
  // create_view only draws an inline widget the app doesn't render; bots use export_to_excalidraw for a link.
  excalidraw: mcp.connector({ url: MCP_SERVERS.excalidraw, redirectUrl, hide: ['create_view'] }),
  mcp: mcp.connector({ redirectUrl }),
  gmail: google.connector('gmail'),
  drive: google.connector('drive'),
  google: google.connector('google'),
  google_chat: google.connector('google_chat'),
  google_contacts: google.connector('google_contacts'),
  google_search: google.connector('google_search'),
}

listen((event) => {
  if (event.target?.type !== 'connection') return
  toolCache.delete(event.target.id)
  actionCache.delete(event.target.id)
  down.delete(event.target.id)
  flagged.delete(event.target.id)
})

export const connectionService = {
  redirectUrl,

  async reachable({ bot }: { bot: { id: string; owner_id: string } }): Promise<ReachableConnection[]> {
    return db.selectFrom('connection as c').innerJoin('connection_access as g', 'g.connection_id', 'c.id').select(['c.id', 'c.kind', 'c.name'])
      .where('g.agent_id', '=', bot.id).orderBy('c.created_at').execute()
  },

  async list({ actor }: { actor: Caller }): Promise<Connection[]> {
    const rows = await db.selectFrom('connection').select(COLUMNS).orderBy(sql`lower(name)`).orderBy('created_at').execute()
    return connectionsOf({ rows })
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<Connection> {
    const [connection] = await connectionsOf({ rows: [await rowOf(id)] })
    return connection
  },

  async create({ actor, kind = 'postgres', name, dsn, deployKey, token, url, header }: { actor: Caller } & CreateConnection): Promise<Connection> {
    const { config, account } = await keyedConfig({ kind, dsn, deployKey, token, url, header })
    return connectionService.save({ actor, kind, name, config, account, signIn: false })
  },

  async reconnect({ actor, id, dsn, deployKey, token, repositories }: { actor: Caller; id: string } & ReconnectConnection): Promise<Connection> {
    const row = await connectionService.owned({ actor, id })
    if (row.kind === 'github') {
      const { config, account } = await github.recheck(connectionService.unsealed(row.config), repositories)
      return connectionService.save({ actor, kind: row.kind, name: row.name, config, account, signIn: false, id })
    }
    const kind = KEYED_KINDS.find((each) => each === row.kind)
    if (row.sign_in || !kind) throw new HttpError(400, `${row.name} connects by signing in. Sign in again instead.`)
    const before = connectionService.unsealed(row.config)
    const url = typeof before.url === 'string' ? before.url : undefined
    const clean = token?.trim()
    if (clean !== undefined && /\s/.test(clean)) throw new HttpError(400, 'Paste the token as it is, with no spaces.', { param: 'token' })
    const { config, account } = await keyedConfig({ kind, dsn, deployKey, token: clean, url, header: clean ? `Authorization: Bearer ${clean}` : undefined })
    return connectionService.save({ actor, kind, name: row.name, config, account, signIn: false, id })
  },

  async save({ actor, kind, name, config, account, signIn, id }: { actor: Caller; kind: ConnectionKind; name: string; config: Secret; account: string; signIn: boolean; id?: string }): Promise<Connection> {
    if (id) {
      await connectionRecords.edit({ id, change: ({ value }) => ({ value: { ...value, account, reconnectedAt: new Date().toISOString() }, secret: config }) })
      emit({ name: 'connection.reconnected', actor, target: { type: 'connection', id, kind } })
      return connectionService.get({ actor, id })
    }
    const made = newId('cn')
    const given = name.trim().slice(0, 60)
    await connectionRecords.put({ id: made, ownerId: actor.id, value: { kind, name: given && given !== kind ? given : CONNECTION_TITLES[kind], account, signIn, createdAt: new Date().toISOString() }, secret: config })
    emit({ name: 'connection.created', actor, target: { type: 'connection', id: made, kind } })
    return connectionService.get({ actor, id: made })
  },

  unsealed: (sealed: string): Record<string, unknown> => {
    const config: unknown = JSON.parse(unseal(sealed))
    return typeof config === 'object' && config !== null ? { ...config } : {}
  },

  async owned({ actor, id }: { actor?: Caller; id: string }): Promise<Row & { config: string }> {
    const row = await db.selectFrom('connection').select([...COLUMNS, 'config']).where('id', '=', (await rowOf(id)).id).executeTakeFirstOrThrow()
    if (actor && !isAdmin(actor) && row.owner_id !== actor.id) throw new HttpError(403, 'Only the person who added this connection or an admin can change or delete it.')
    return row
  },

  async delete({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'connection'>> {
    const row = await connectionService.owned({ actor, id })
    await connectionRecords.remove(id)
    emit({ name: 'connection.deleted', actor, target: { type: 'connection', id, name: row.name } })
    return deleted({ id, object: 'connection' })
  },

  async wipe(): Promise<void> {
    await db.deleteFrom('connection').execute()
    for (const { id } of PROVIDERS) await settings.forgetProvider(id)
    toolCache.clear()
    actionCache.clear()
  },

  async rotatable(): Promise<{ id: string; kind: string; name: string }[]> {
    const rows = await db.selectFrom('connection').select(['id', 'kind', 'name']).orderBy('created_at').execute()
    const keyed = PROVIDERS.filter((info) => info.id !== 'claude' || settings.seatToken()).filter((info) => providers[info.id].connected())
    return [...rows, ...keyed.map((info) => ({ id: info.id, kind: 'provider', name: info.name }))]
  },

  async repositories({ actor, id }: { actor: Caller; id: string }): Promise<{ data: string[]; available: string[]; manageUrl?: string }> {
    const connection = await connectionService.get({ actor, id })
    if (connection.kind !== 'github') return { data: [], available: [] }
    return github.repositoriesOf(connectionService.unsealed((await connectionService.owned({ id })).config))
  },

  async listTools({ actor, connectionId }: { actor: Caller; connectionId: string }): Promise<ConnectionTool[]> {
    const connection = await connectionService.get({ actor, id: connectionId })
    const tools = await toolsOf({ id: connection.id, kind: connection.kind }).catch((err: unknown) => {
      throw new HttpError(502, `${connection.name} didn't list its tools: ${messageOf(err)}`)
    })
    return toolsShown({ connection, tools, discovered: [...actionCache.get(connection.id)?.values() ?? []] })
  },

  async tools({ bot }: { bot: { id: string; owner_id: string } }): Promise<BotTool[]> {
    const connections = await connectionService.reachable({ bot })
    const lists = await Promise.all(connections.map(async (connection) => {
      const tools = await toolsOf(connection).catch(async (err: unknown) => {
        const error = messageOf(err)
        log.warn({ event: 'connection.tools_failed', connection: connection.id, error })
        down.set(connection.id, error)
        if (problemOf(error) === 'auth' && !flagged.has(connection.id)) {
          flagged.add(connection.id)
          await record({ botId: bot.id, connectionId: connection.id, tool: 'list_tools', reason: `List ${connection.name}'s tools`, outcome: 'failed', args: {}, error })
        }
        return []
      })
      if (tools.length) down.delete(connection.id)
      return tools.map((spec) => ({ name: `${connection.kind}_${spec.name}`, connection, spec }))
    }))
    return lists.flat()
  },

  async unreachable({ bot }: { bot: { id: string; owner_id: string } }): Promise<string[]> {
    return (await connectionService.reachable({ bot })).flatMap((connection) => {
      const error = down.get(connection.id)
      if (!error) return []
      return [problemOf(error) === 'auth' ? `${connection.name} [${connection.id}]: signed out, so its tools are hidden. Ask your owner to press Reconnect on ${connection.name} in OpenHut.` : `${connection.name} [${connection.id}]: didn't list its tools (${error.slice(0, 200)}).`]
    })
  },

  async specs({ actor, connectionId }: { actor: Caller; connectionId: string }): Promise<ToolSpec[]> {
    const connection = await connectionService.get({ actor, id: connectionId })
    const specs = await toolsOf({ id: connection.id, kind: connection.kind }).catch((err: unknown) => {
      throw new HttpError(502, `${connection.name} didn't list its tools: ${messageOf(err)}`)
    })
    return permissions.actions({ specs, discovered: [...actionCache.get(connection.id)?.values() ?? []] })
  },

  async call({ bot, name, args, connectionId, reason, origin, signal }: { bot: { id: string; owner_id: string }; name: string; args: Record<string, unknown>; connectionId?: string; reason: string; origin?: unknown; signal?: AbortSignal }): Promise<{ text: string; isError: boolean }> {
    const session = sessionIn(origin)
    const matches = (await connectionService.tools({ bot })).filter((tool) => tool.name === name && (!connectionId || tool.connection.id === connectionId))
    if (!matches.length) {
      await record({ botId: bot.id, session, connectionId: null, tool: name, reason, outcome: 'denied', args, error: `This bot has no connection with ${name}.` })
      return { text: `Denied: no connection grants ${name} to this bot.`, isError: true }
    }
    if (matches.length > 1) {
      await record({ botId: bot.id, session, connectionId: null, tool: name, reason, outcome: 'failed', args, error: `More than one connection has ${name}.` })
      return { text: `More than one connection has ${name}; pass connectionId (${matches.map((m) => m.connection.id).join(', ')}).`, isError: true }
    }
    const [{ connection, spec }] = matches
    const action = await actionOf({ connection, spec, args })
    const state = await permissions.decide({ botId: bot.id, connectionId: connection.id, spec: action?.spec ?? spec })
    if (state === 'ask') {
      const invalid = action && schemaError({ spec: action.spec, args: innerArgs({ spec, args }) })
      if (invalid) {
        await record({ botId: bot.id, session, connectionId: connection.id, tool: name, reason, outcome: 'failed', app: connection.name, spec, action, args, error: invalid })
        return { text: `Not asked: the arguments for ${action.spec.name} don't match its schema, so it would fail. ${invalid}\nFix them (check its schema) and call again.`, isError: true }
      }
      const inner = action && { name: action.spec.name, label: action.label }
      const destructive = action ? permissions.undoable(action.spec, innerArgs({ spec, args })) : permissions.undoable(spec, args)
      const asked = await asks.create({ botId: bot.id, kind: 'call_tool', input: { connectionId: connection.id, tool: spec.name, name, arguments: args, action: inner, destructive }, description: reason, origin, unattended: await routineService.inRun(bot.id, origin) })
      await record({ botId: bot.id, session, connectionId: connection.id, tool: name, reason, outcome: 'asked', app: connection.name, spec, action, args })
      return { text: asked, isError: false }
    }
    return run({ botId: bot.id, session, threadId: await threadService.callerThread({ botId: bot.id, origin }), tool: { name, connection, spec }, action, args, reason, approvedBy: null, signal })
  },

  // A refresh is a single pre-authorized read. Never put the source or its arguments in the bot’s journal.
  async snapshot({ bot, name, args, connectionId }: { bot: { id: string; owner_id: string }; name: string; args: Record<string, unknown>; connectionId: string }) {
    if (JSON.stringify(redactValues(args)) !== JSON.stringify(args)) throw new HttpError(400, 'Keep credentials in Connections. Leave them out of the tool arguments.')
    const matches = (await connectionService.tools({ bot })).filter((tool) => tool.name === name && tool.connection.id === connectionId)
    const tool = matches[0]
    const spec = tool?.spec
    if (matches.length !== 1 || !spec?.annotations?.readOnlyHint || spec.annotations.destructiveHint || permissions.groupOf(spec) !== 'read' || permissions.isCatchAll(spec)
      || await permissions.decide({ botId: bot.id, connectionId, spec }) !== 'allow') {
      throw new HttpError(403, 'Choose a read-only tool this bot can use without asking for approval.')
    }
    const result = await run({ botId: bot.id, tool, args, reason: 'Refresh a private app snapshot', approvedBy: null, snapshot: true })
    if (result.isError) throw new HttpError(424, 'The source didn’t return a snapshot. Check the connection and the tool’s arguments.')
    return result.text
  },

  async callApproved({ actor, botId, connectionId, tool, args, reason }: { actor: Caller; botId: string; connectionId: string; tool: string; args: Record<string, unknown>; reason: string }): Promise<{ text: string; isError: boolean }> {
    const granted = (await connectionService.tools({ bot: { id: botId, owner_id: '' } })).find((each) => each.connection.id === connectionId && each.spec.name === tool)
    if (!granted) return { text: `Not run: ${tool} isn't on a connection this bot can use any more.`, isError: true }
    const action = await actionOf({ connection: granted.connection, spec: granted.spec, args })
    return run({ botId, tool: granted, action, args, reason, approvedBy: actor.id })
  },

  callsSince({ botId, session, since }: { botId: string; session?: string; since: number }): ConnectionCall[] {
    return (journal.get(botId) ?? []).filter((call) => call.at >= since && (!session || !call.session || call.session === session))
  },

  toolsOf: (connection: { id: string; kind: ConnectionKind }): Promise<ToolSpec[]> => toolsOf(connection),

  execute({ connection, tool, args }: { connection: ReachableConnection; tool: string; args: Record<string, unknown> }): Promise<{ text: string; isError: boolean }> {
    return withConnector(connection, (ctx) => CONNECTORS[connection.kind].call({ ...ctx, tool, args }))
  },
}

const sessionIn = (origin: unknown): string | undefined => origin && typeof origin === 'object' && 'chat_id' in origin && typeof origin.chat_id === 'string' ? origin.chat_id : undefined

async function actionOf({ connection, spec, args }: { connection: ReachableConnection; spec: ToolSpec; args: Record<string, unknown> }): Promise<{ spec: ToolSpec; label: string } | undefined> {
  if (!permissions.isCatchAll(spec)) return undefined
  const declared = Object.keys(spec.schema.properties ?? {})
  const keys = (declared.length ? declared : Object.keys(args)).filter((each) => /name|tool/i.test(each) && typeof args[each] === 'string')
  const name = keys.length === 1 ? String(args[keys[0]]) : ''
  if (!name || name.startsWith('*')) return { spec: { name: '*other', description: humanized(spec.name), schema: {} }, label: humanized(spec.name) }
  const known = actionCache.get(connection.id) ?? new Map<string, ToolSpec>()
  actionCache.set(connection.id, known)
  const found = known.get(name) ?? await lookUp({ connection, name }).catch((err: unknown) => {
    log.warn({ event: 'connection.action_lookup_failed', connection: connection.id, error: messageOf(err) })
    return undefined
  })
  const action = permissions.byVerb(found ?? { name, description: humanized(name), schema: {} })
  known.set(name, action)
  return { spec: action, label: actionLabel(action) }
}

export function toolsShown({ connection, tools, discovered }: { connection: { kind: string; name: string }; tools: ToolSpec[]; discovered: ToolSpec[] }): ConnectionTool[] {
  const catchAll = tools.find(permissions.isCatchAll)
  const shown = ({ tool, kind, label }: { tool: ToolSpec; kind: ConnectionTool['kind']; label: string }): ConnectionTool => ({ object: 'connection_tool', name: `${connection.kind}_${tool.name}`, label, description: tool.description, group: permissions.groupOf(tool), kind })
  const plain = tools.filter((tool) => !permissions.isCatchAll(tool) && !(catchAll && DISCOVERY.test(tool.name))).map((tool) => shown({ tool, kind: 'tool', label: tool.annotations?.title?.trim() || labelOf({ name: tool.name }).label }))
  if (!catchAll) return plain
  return [...plain, shown({ tool: catchAll, kind: 'catch_all', label: `Any ${connection.name} action` }), ...discovered.map((tool) => shown({ tool, kind: 'action', label: actionLabel(tool) }))]
}

function actionLabel(action: ToolSpec): string {
  return action.annotations?.title || (action.description.length <= 60 ? action.description : humanized(action.name))
}

// ponytail: the action list lives in memory, so a restart forgets which inner actions were seen (their saved settings stay).
async function lookUp({ connection, name }: { connection: ReachableConnection; name: string }): Promise<ToolSpec> {
  const lookups = (await toolsOf(connection)).filter((tool) => !permissions.isCatchAll(tool) && DISCOVERY.test(tool.name))
    .sort((a, b) => Number(/schema|describe/i.test(b.name)) - Number(/schema|describe/i.test(a.name)))
  let spec: ToolSpec = { name, description: humanized(name), schema: {} }
  for (const tool of lookups) {
    const arg = firstStringArg(tool.schema) ?? 'name'
    const result = await connectionService.execute({ connection, tool: tool.name, args: { [arg]: name } })
    const found = result.isError ? undefined : labeled({ value: parsed(result.text), name })
    if (found?.annotations && !spec.annotations) spec = { ...spec, annotations: found.annotations, meta: found.meta, description: found.description ?? spec.description }
    if (found?.schema && !Object.keys(spec.schema).length) spec = { ...spec, schema: found.schema }
    if (spec.annotations && Object.keys(spec.schema).length) break
  }
  return spec
}

function labeled({ value, name }: { value: unknown; name: string }): Partial<ToolSpec> | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const each = value as Record<string, unknown>
  const named = typeof each.name !== 'string' || each.name === name || name.endsWith(`/${each.name}`)
  const annotations = objectOf(each.annotations)
  const schema = objectOf(each.inputSchema ?? each.input_schema)
  if (named && (annotations || schema)) {
    return { description: typeof each.description === 'string' ? each.description : undefined, annotations: annotations as ToolSpec['annotations'], meta: objectOf(each._meta), schema }
  }
  for (const child of Object.values(each)) {
    const found = labeled({ value: child, name })
    if (found) return found
  }
  return undefined
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function innerArgs({ spec, args }: { spec: ToolSpec; args: Record<string, unknown> }): unknown {
  const properties = (spec.schema.properties ?? {}) as Record<string, { type?: unknown }>
  const key = Object.keys(properties).find((each) => /arg|param|input/i.test(each)) ?? Object.keys(properties).find((each) => properties[each]?.type === 'object')
  return key ? args[key] ?? {} : undefined
}

function schemaError({ spec, args }: { spec: ToolSpec; args: unknown }): string | undefined {
  if (args === undefined || (!spec.schema.properties && !spec.schema.required)) return undefined
  try {
    const result = z.fromJSONSchema(spec.schema as Parameters<typeof z.fromJSONSchema>[0]).safeParse(args)
    return result.success ? undefined : z.prettifyError(result.error)
  } catch {
    return undefined
  }
}

function firstStringArg(schema: Record<string, unknown>): string | undefined {
  const properties = (schema.properties ?? {}) as Record<string, { type?: unknown }>
  const required = Array.isArray(schema.required) ? schema.required.map(String) : []
  return [...required, ...Object.keys(properties)].find((key) => properties[key]?.type === 'string')
}

function parsed(text: string): unknown {
  try { return JSON.parse(text) } catch { return undefined }
}

function humanized(name: string): string {
  const words = (name.split('/').pop() ?? name).replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

type Call = { snapshot?: boolean; botId: string; session?: string; threadId?: string; tool: BotTool; action?: Action; args: Record<string, unknown>; reason: string; approvedBy: string | null; signal?: AbortSignal }
type Answer = { text: string; isError: boolean }

// Calls past the limit wait their turn. A write that Stop couldn't take back is turned away instead: it could still run after the person pressed it.
async function run(call: Call): Promise<Answer> {
  const { botId, tool: { connection, spec }, action, signal, approvedBy } = call
  const key = `${botId}:${connection.id}`
  const line = lines.get(key) ?? pLimit(PER_BOT_CONNECTION)
  lines.set(key, line)
  const waits = !!signal || !!approvedBy || permissions.groupOf(action?.spec ?? spec) === 'read'
  if (waits || line.activeCount < PER_BOT_CONNECTION) return line(() => {
    signal?.throwIfAborted()
    return runNow(call)
  })
  await record({ botId, session: call.session, connectionId: connection.id, tool: call.tool.name, reason: call.reason, outcome: 'failed', app: connection.name, spec, action, args: call.snapshot ? {} : call.args, error: 'Too many calls to this connection at once.' })
  return { text: `Busy: ${line.activeCount} calls to this connection are already running for this bot. Wait for them to finish.`, isError: true }
}

async function runNow({ botId, session, threadId, tool: { name, connection, spec }, action, args, reason, approvedBy, snapshot }: Call): Promise<Answer> {
  const started = Date.now()
  const done = (outcome: 'allowed' | 'failed', output: string) => record({ botId, session, connectionId: connection.id, tool: name, reason, outcome, ms: Date.now() - started, approvedBy, app: connection.name, spec, action, args: snapshot ? {} : args, ...snapshot ? {} : outcome === 'failed' ? { error: output } : { output } })
  try {
    const sent = await signedArgs({ botId, kind: connection.kind, tool: spec.name, args })
    const result = await connectionService.execute({ connection, tool: spec.name, args: sent })
    if (snapshot) {
      await done(result.isError ? 'failed' : 'allowed', '')
      return result
    }
    if (result.text.length > MAX_REPLY) throw new Error(`Result too large for the bot (${Math.round(result.text.length / 1024)} KB, the limit is 64 KB). Ask for less.`)
    await done(result.isError ? 'failed' : 'allowed', redact(result.text))
    const notes = result.isError ? [] : await resultNotes({ botId, threadId, kind: connection.kind, tool: spec.name, args: sent, text: result.text })
    return { text: redact([result.text, ...notes].join('\n\n')), isError: result.isError }
  } catch (err) {
    await done('failed', redact(messageOf(err)))
    return { text: redact(`Failed: ${messageOf(err)}`).slice(0, 2000), isError: true }
  }
}

async function resultNotes({ botId, threadId, kind, tool, args, text }: { botId: string; threadId?: string; kind: ConnectionKind; tool: string; args: Record<string, unknown>; text: string }): Promise<string[]> {
  const notes = await Promise.all(plugins().map((plugin) => plugin.connectorResult?.({ botId, threadId, kind, tool, args, text }).catch((err: unknown) => {
    log.warn({ event: 'connection.result_note_failed', agent: botId, plugin: plugin.name, error: messageOf(err) })
    return undefined
  })))
  return notes.filter((note) => note !== undefined)
}

async function signedArgs({ botId, kind, tool, args }: { botId: string; kind: ConnectionKind; tool: string; args: Record<string, unknown> }): Promise<Record<string, unknown>> {
  let sent = args
  for (const plugin of plugins()) if (plugin.connectorCall) sent = await plugin.connectorCall({ botId, kind, tool, args: sent })
  return sent
}

async function record({ botId, session, connectionId, tool, reason, outcome, ms = 0, approvedBy = null, app, spec, action, args, output, error }: { botId: string; session?: string; connectionId: string | null; tool: string; reason: string; outcome: Outcome; ms?: number; approvedBy?: string | null; app?: string; spec?: ToolSpec; action?: Action; args: Record<string, unknown>; output?: string; error?: string }): Promise<void> {
  const calls = journal.get(botId) ?? []
  calls.push({ at: Date.now(), session, name: tool, reason, connectionId, app: app ?? null, spec, action, args, outcome, ms, output: output?.slice(0, JOURNAL_TEXT), error: error?.slice(0, JOURNAL_TEXT) })
  journal.set(botId, calls.slice(-JOURNAL))
  await db.insertInto('tool_call').values({ agent_id: botId, connection_id: connectionId, tool, reason: reason.slice(0, 500), outcome, ms, approved_by: approvedBy, problem: outcome === 'failed' ? problemOf(error) : null }).execute()
}

async function keyedConfig({ kind, dsn, deployKey, token, url, header }: Omit<CreateConnection, 'name'>): Promise<{ config: Secret; account: string }> {
  if (kind === 'clickhouse') {
    if (!dsn) throw new HttpError(400, 'Paste the ClickHouse address.', { param: 'dsn' })
    return { config: { dsn }, account: await clickhouse.probe(dsn) }
  }
  if (kind === 'betterstack') {
    if (!token) throw new HttpError(400, 'Paste the Telemetry API token.', { param: 'token' })
    return { config: { token: token.trim() }, account: await betterstack.probe(token.trim()) }
  }
  if (kind === 'convex') {
    if (!deployKey) throw new HttpError(400, 'Paste the deploy key.', { param: 'deployKey' })
    return { config: { deployKey: deployKey.trim() }, account: await convex.probe(deployKey.trim()) }
  }
  if (kind === 'excalidraw') return { config: {}, account: new URL(MCP_SERVERS.excalidraw).host }
  if (kind === 'mcp') {
    if (!url) throw new HttpError(400, 'Paste the MCP server URL.', { param: 'url' })
    const headers = mcp.parseHeader(header)
    const tools = await mcp.probe({ url, headers }).catch((err: unknown) => {
      if (err instanceof HttpError) throw err
      const host = new URL(url).host
      throw new HttpError(400, mcp.askedForSignIn(err) ? `${host} needs a sign-in. Choose Sign in, or check the header.` : `${host} didn’t answer as an MCP server: ${messageOf(err).replace(/\.+$/, '')}. Check the address.`, { param: 'url' })
    })
    return { config: { url, headers }, account: `${new URL(url).host} · ${tools} tools` }
  }
  if (!dsn) throw new HttpError(400, 'Paste a postgres:// connection string.', { param: 'dsn' })
  return { config: { dsn }, account: await postgres.probe(dsn) }
}

async function toolsOf(connection: { id: string; kind: ConnectionKind }): Promise<ToolSpec[]> {
  const cached = toolCache.get(connection.id)
  if (cached && Date.now() - cached.at < TOOLS_FRESH_MS) return cached.tools
  const tools = await withConnector(connection, (ctx) => CONNECTORS[connection.kind].tools(ctx))
  toolCache.set(connection.id, { at: Date.now(), tools })
  return tools
}

function withConnector<T>(connection: { id: string; kind: ConnectionKind }, fn: (ctx: ConnectorContext) => Promise<T>): Promise<T> {
  const work = async () => {
    const row = await db.selectFrom('connection').select('config').where('id', '=', connection.id).executeTakeFirstOrThrow()
    return fn({ config: JSON.parse(unseal(row.config)), refresh: (renew) => connectionRecords.refresh({ id: connection.id, renew }) })
  }
  if (!isSignIn(connection.kind)) return work()
  const next = (queues.get(connection.id) ?? Promise.resolve()).catch(() => undefined).then(work)
  queues.set(connection.id, next)
  return next.finally(() => { if (queues.get(connection.id) === next) queues.delete(connection.id) })
}

async function rowOf(id: string): Promise<Row> {
  const row = /^cn_[a-z0-9]{8,16}$/.test(id) ? await db.selectFrom('connection').select(COLUMNS).where('id', '=', id).executeTakeFirst() : undefined
  if (!row) throw new HttpError(404, 'That connection doesn\'t exist. It may have been deleted.')
  return row
}

async function connectionsOf({ rows }: { rows: Row[] }): Promise<Connection[]> {
  if (!rows.length) return []
  const ids = rows.map((row) => row.id)
  const [owners, counts, successes, recent] = await Promise.all([
    db.selectFrom(roster()).select(['id', 'email']).where('id', 'in', rows.map((row) => row.owner_id)).execute(),
    db.selectFrom('connection_access').select((eb) => ['connection_id', eb.fn.countAll<string>().as('n')]).where('connection_id', 'in', ids).groupBy('connection_id').execute(),
    db.selectFrom('tool_call').select((eb) => ['connection_id', eb.fn.max('at').as('at')]).where('connection_id', 'in', ids).where('outcome', '=', 'allowed').groupBy('connection_id').execute(),
    db.selectFrom((eb) => eb.selectFrom('tool_call as e').innerJoin('connection as c', 'c.id', 'e.connection_id')
      .select(['e.connection_id', 'e.at', 'e.outcome', 'e.problem', sql<number>`row_number() over (partition by e.connection_id order by e.id desc)`.as('n')])
      .where('e.connection_id', 'in', ids).where('e.outcome', 'in', ['allowed', 'failed']).where(sql<boolean>`(c.reconnected_at is null or e.at > c.reconnected_at)`).as('r'))
      .selectAll().where('n', '<=', REPEATED).orderBy('n').execute(),
  ])
  const ownerName = new Map(owners.map((owner) => [owner.id, owner.email]))
  const bots = new Map(counts.map((count) => [count.connection_id, Number(count.n)]))
  const lastSuccess = new Map(successes.map((success) => [success.connection_id, success.at]))
  return rows.map((row) => {
    const success = lastSuccess.get(row.id)
    return {
      id: row.id, object: 'connection', kind: row.kind, name: row.name, account: row.account, signIn: row.sign_in,
      ownerId: row.owner_id, ownerName: ownerName.get(row.owner_id) ?? 'someone',
      canDelete: true, agents: bots.get(row.id) ?? 0,
      status: statusOf({ signIn: row.sign_in, calls: recent.filter((call) => call.connection_id === row.id), now: Date.now() }), lastSuccessAt: success ? new Date(success).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
    }
  })
}

export function statusOf({ signIn, calls, now }: { signIn: boolean; calls: { at: Date | string; outcome: string; problem: string | null }[]; now: number }): ConnectionStatus {
  const [latest] = calls
  if (latest?.outcome === 'failed' && latest.problem === 'auth') return signIn ? 'signed_out' : 'rejected'
  const repeated = calls.length >= REPEATED && calls.slice(0, REPEATED).every((call) => call.outcome === 'failed')
  if (repeated && now - new Date(latest.at).getTime() < RECENT_MS) return 'failing'
  return 'connected'
}

export const problemOf = (error?: string): 'auth' | null => error && SIGNED_OUT.test(error) ? 'auth' : null

const isSignIn = (kind: ConnectionKind): boolean => (SIGN_IN_KINDS as readonly string[]).includes(kind)

export type ReachableConnection = { id: string; kind: ConnectionKind; name: string }
export type ConnectionCall = { at: number; session?: string; name: string; reason?: string; connectionId: string | null; app: string | null; spec?: ToolSpec; action?: Action; args: Record<string, unknown>; outcome: Outcome; ms: number; output?: string; error?: string }
type Outcome = 'allowed' | 'asked' | 'denied' | 'failed'
type Action = { spec: ToolSpec; label: string }
export type BotTool = { name: string; connection: ReachableConnection; spec: ToolSpec }

type Row = Pick<Selectable<Database['connection']>, (typeof COLUMNS)[number]>
