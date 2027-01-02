import { mkdirSync } from 'node:fs'
import { BACKGROUND_CONTEXT as ctx, awaitWithContext } from '@earendil-works/chord/context'
import { normalizeContext, createModels, createProvider, type Model, type ProviderStreams } from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { CodemodeSandbox, type CodemodeRunOptions } from '@earendil-works/pi-codemode'
import { GenerationTask, Harness, LiveDoc, createRegistry, defineExtension, defineTool, hook, type Conversation, type Extension, type ToolRegistration, type ConversationId, type EntryId } from '@earendil-works/pi-durable'
import { createCodemodeExtension } from '@earendil-works/pi-durable/codemode'
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite'
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from '@earendil-works/pi-durable/storage/sqlite/node'
import * as z from 'zod'
import { isAsk } from '../core/asks.ts'
import { APP_PLATFORM } from '../core/plugin.ts'
import { plugins } from '../core/plugins.ts'
import { GENERIC } from '../core/skills.ts'
import type { GatewayBot } from '../server/bots/bot-service.ts'
import { providers } from '../plugins/models/providers/index.ts'
import type { Slots } from '../plugins/models/model-slots.ts'
import { removal } from '../server/bots/removal.ts'
import { sleep } from '../server/bots/sleep.ts'
import { chatFiles } from '../server/threads/chat-files.ts'
import { agentd } from '../computers/runtime.ts'
import { config } from '../server/platform/config.ts'
import { db } from '../server/platform/db.ts'
import { orgScope } from '../server/platform/org-scope.ts'
import { withCompleteImages } from './images.ts'
import { type SearchTool, withWebSearch } from './web-search.ts'
import { codexStreams } from './codex-api.ts'
import { antigravityApi } from './antigravity-api.ts'

type ModelApi = 'anthropic' | 'openai' | 'responses' | 'codex' | 'antigravity'
const API: Record<ModelApi, string> = { anthropic: 'anthropic-messages', openai: 'openai-completions', responses: 'openai-responses', codex: 'openai-codex-responses', antigravity: 'google-antigravity' }
const jwtPart = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const CODEX_STAND_IN = `${jwtPart({ alg: 'none' })}.${jwtPart({ 'https://api.openai.com/auth': { chatgpt_account_id: 'openhut' } })}.gateway`
const SERVER_HOST = config.host === '0.0.0.0' ? '127.0.0.1' : config.host
const CONTEXT_WINDOW = 200_000
const MAX_TOKENS = 16_000
const PLAN_MAX_TOKENS = 64_000
const MAX_CUTS = 3
const CUT_OFF = 'OpenHut: your last reply was cut off at its length limit. If you were calling a tool, that call did not run: do it in smaller steps, one part at a time. If you were writing your answer, carry on from the exact word where it stopped, without repeating anything.'
const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
const WRITE_MAX = 60_000
const CLAUDE_SEAT = 'sk-ant-oat01-'
const SCRIPT_MS = 600_000
const SCRIPT_MEMORY = 64 * 1024 * 1024
const MAX_WAITING = 1000
const RERUN = 'Approving runs that one call, so before you run the script again, make it skip what is done.'
export const TOO_LONG = '[stopped: the command ran too long]'
export const STOPPED_TO_ASK = 'Stopped this script at its first approval.'
const NOT_RUN = `Not run: an earlier call in this script waits for approval. ${RERUN}`
const DESCRIBE_SCRIPT = 'Give a description: one short sentence for your owner, starting with a verb.'
const FULL = 'The server already runs as many scripts as it can. Try again in a minute.'

type Origin = { agent: GatewayBot; session: string; org: string }
const origins = new Map<ConversationId, Origin>()
const cuts = new Map<ConversationId, number>()
let opened: Promise<{ harness: Harness; database: NodeSqliteDatabase }> | undefined
const models = createModels()

export const library = {
  ctx,

  harness: async (): Promise<Harness> => (await (opened ??= open())).harness,

  async conversation({ known, bot, session, from }: { known: string | null; bot: GatewayBot; session: string; from?: string | null }): Promise<Conversation> {
    const harness = await library.harness()
    const open = async (id: string | null | undefined) => id ? harness.conversation(Number(id) as ConversationId, ctx) : undefined
    const conversation = await open(known) ?? await forkSettled(harness, await open(from)) ?? await harness.createConversation({ ownership: { kind: 'ownerless' } }, ctx)
    origins.set(conversation.id, { agent: bot, session, org: orgScope.current() })
    return conversation
  },

  async forget(botId: string): Promise<void> {
    const rows = await db.selectFrom('loop_session').select('session').where('agent_id', '=', botId).execute()
    if (!rows.length) return
    const { harness, database } = await (opened ??= open())
    const ids = rows.map((row) => Number(row.session) as ConversationId)
    for (const id of ids) await (await harness.conversation(id, ctx))?.abort(ctx)
    for (const id of ids) {
      await database.transaction(async (tx) => {
        const documents = `select id from documents where (scope_kind = 'conversation' and owner_id = ?1) or (scope_kind = 'task' and owner_id in (select id from tasks where conversation_id = ?1))`
        await tx.run(`delete from document_revisions where document_id in (${documents})`, id)
        await tx.run(`delete from documents where id in (${documents})`, id)
        for (const table of ['entries', 'submissions', 'tasks']) await tx.run(`delete from ${table} where conversation_id = ?1`, id)
        await tx.run('delete from conversations where id = ?1', id)
      })
      origins.delete(id)
    }
  },

  model({ botId, token, slots, search }: { botId: string; token: string; slots: Slots; search?: SearchTool }) {
    const { id, baseUrl, spec, streams, key } = modelParts(botId, token, slots, search)
    models.setProvider(createProvider({
      id, baseUrl, models: [spec], api: streams,
      auth: { apiKey: { name: 'OpenHut bot token', resolve: async () => ({ auth: { apiKey: key }, source: 'openhut' }) } },
    }))
    return { provider: id, modelId: spec.id }
  },
}

async function forkSettled(harness: Harness, source: Conversation | undefined): Promise<Conversation | undefined> {
  if (!source) return undefined
  const first = (await harness.snapshot(LiveDoc, source.id, ctx))?.run?.first
  const before = first === undefined ? {} : { maxEntryId: (first - 1) as EntryId }
  const [last] = (await source.entries(before, 1, undefined, ctx)).items
  return last && source.fork(last.id, { ownership: { kind: 'ownerless' } }, ctx)
}

function modelParts(botId: string, token: string, slots: Slots, search?: SearchTool) {
  const slot = slots.primary
  // Title and review tasks can run alongside chat. Keep their provider registrations separate.
  const id = search ? `openhut-${botId}` : `openhut-${botId}-plain`
  const gateway = config.cloud ? `http://${SERVER_HOST}:${config.port}/gateway` : `http://127.0.0.1:${config.gatewayPort}`
  const { api: route, baseUrl, model } = routeOf({ gateway, slot })
  const api = search && slot.provider === 'openai' ? 'responses' : route
  const key = api === 'anthropic' ? `${CLAUDE_SEAT}${token}` : api === 'codex' ? CODEX_STAND_IN : token
  const spec = {
    id: model, name: model, api: API[api], provider: id, baseUrl,
    input: ['text', 'image'], cost: COST, reasoning: route !== 'openai', ...api === 'anthropic' && { compat: { forceAdaptiveThinking: true } }, thinkingLevelMap: { xhigh: 'xhigh' }, contextWindow: slot.contextLength ?? CONTEXT_WINDOW, maxTokens: api === 'anthropic' || api === 'codex' ? PLAN_MAX_TOKENS : MAX_TOKENS,
  } as Model<string>
  const streams = withWebSearch(streamsOf({ api, token }), search)
  return { id, baseUrl, spec, streams, key }
}

// A single, tool-free completion. Never add private data to an agent session.
export async function complete({ botId, token, slots, system, input }: { botId: string; token: string; slots: Slots; system: string; input: string }): Promise<string> {
  const { spec, streams, key } = modelParts(botId, token, slots)
  const answer = await streams.streamSimple(spec, normalizeContext({
    systemPrompt: system, messages: [{ role: 'user', content: input, timestamp: Date.now() }],
  }), { apiKey: key, signal: AbortSignal.timeout(45_000) }).result()
  if (answer.stopReason !== 'stop') throw new Error('Incomplete model response')
  return answer.content.flatMap((part) => part.type === 'text' ? [part.text] : []).join('')
}

removal.on((botId) => library.forget(botId))

async function open(): Promise<{ harness: Harness; database: NodeSqliteDatabase }> {
  mkdirSync(config.dataDir, { recursive: true })
  const database = await openNodeSqliteDatabase(`${config.dataDir}/loop.sqlite`)
  const storage = await SqliteStorage.open(database)
  const registry = createRegistry()
  registry.install(defineExtension({
    name: 'openhut',
    tools: [...openhutTools(), terminal, writeFile],
    hooks: [hook(GenerationTask, { beforeRequest: ({ messages }) => ({ messages: messages.map(withCompleteImages) }), onYield: ({ stopReason }, { conversationId }) => carryOn(stopReason, conversationId) })],
  }))
  registry.install(codemode(createCodemodeExtension({ sandbox: scripts, models: false })))
  const harness = await Harness.open(storage, { models, registry, identity: { attribution: null }, settings: { steeringMode: 'all' } }, ctx)
  harness.resume()
  return { harness, database }
}

// Pi takes a reply that hit its length limit for the answer, and drops the tool call it was writing.
function carryOn(stopReason: string, id: ConversationId): { kind: 'continue'; continue: string } | undefined {
  const cut = stopReason === 'length' ? (cuts.get(id) ?? 0) + 1 : 0
  if (!cut || cut > MAX_CUTS) return void cuts.delete(id)
  cuts.set(id, cut)
  return { kind: 'continue', continue: CUT_OFF }
}

export function codemode(extension: Extension): Extension {
  const described = (tool: ToolRegistration) => {
    const parameters = tool.parameters as { properties: object }
    return { ...tool, description: `${tool.description}\n\n${DESCRIBE_SCRIPT}`, parameters: { ...parameters, properties: { description: { type: 'string', description: DESCRIBE_SCRIPT }, ...parameters.properties } } }
  }
  return { ...extension, tools: extension.tools?.map((tool) => tool.name === 'codemode' ? described(tool) : tool) }
}

function routeOf({ gateway, slot }: { gateway: string; slot: Slots['primary'] }): { api: ModelApi; baseUrl: string; model: string } {
  if (config.modelMode === 'test') return { api: 'openai', baseUrl: `${gateway}/test-llm/v1`, model: `openhut-test-${slot.model}` }
  const provider = providers[slot.provider]
  if (provider.id === 'claude') return { api: 'anthropic', baseUrl: `${gateway}/u/anthropic`, model: provider.route({ gateway, model: slot.model }).model }
  if (provider.id === 'codex') return { api: 'codex', baseUrl: `${gateway}/u/codex`, model: slot.model }
  if (provider.id === 'antigravity') return { api: 'antigravity', baseUrl: `${gateway}/u/antigravity`, model: slot.model }
  const route = provider.route({ gateway, model: slot.model })
  if (!route.baseUrl) throw new Error(`${provider.id} models don't run in the OpenHut loop yet. Pick another model.`)
  return { api: 'openai', baseUrl: route.baseUrl, model: route.model }
}

function streamsOf({ api, token }: { api: ModelApi; token: string }): ProviderStreams {
  if (api === 'anthropic') return anthropicMessagesApi()
  if (api === 'openai') return openAICompletionsApi()
  if (api === 'responses') return openAIResponsesApi()
  if (api === 'antigravity') return antigravityApi({ token })
  return codexStreams(token)
}

async function originOf(id: ConversationId): Promise<Origin> {
  const known = origins.get(id)
  if (known) return known
  const row = await orgScope.everywhere(() => db.selectFrom('loop_session').innerJoin('agent', 'agent.id', 'loop_session.agent_id')
    .select(['agent.id', 'agent.owner_id', 'agent.net', 'loop_session.key', 'loop_session.org_id'])
    .where('loop_session.session', '=', String(id)).executeTakeFirst())
  if (!row) throw new Error('This conversation has no bot any more.')
  const origin = { agent: { id: row.id, owner_id: row.owner_id, net: row.net }, session: row.key, org: row.org_id }
  origins.set(id, origin)
  return origin
}

function openhutTools() {
  return plugins().flatMap((plugin) => Object.entries(plugin.tools ?? {}).filter(([name]) => GENERIC.has(name)).map(([name, tool]) => defineTool({
    name,
    description: tool.description,
    parameters: z.toJSONSchema(z.object(tool.input), { io: 'input' }) as object,
    execute: async (args, api, context) => {
      const script = api.callId.includes('/') ? api.callId.slice(0, api.callId.lastIndexOf('/')) : ''
      if (waiting.has(script)) throw new Error(NOT_RUN)
      const { agent: bot, session, org } = await originOf(api.conversationId)
      const result = await orgScope.run(org, () => tool.run(args as never, { bot, origin: { platform: APP_PLATFORM, chat_id: session }, call: api.callId, signal: context.abortSignal }))
      const { text, isError } = typeof result === 'string' ? { text: result, isError: false } : result
      if (isError) throw new Error(text)
      if (script && isAsk(text)) throw new Error(`${text}\n${stop(script)}`)
      return { output: [{ type: 'text' as const, text }] }
    },
  })))
}

class Scripts extends CodemodeSandbox {
  override start(code: string, options: CodemodeRunOptions) {
    return super.start(code, { ...options, timeoutMs: Math.min(options.timeoutMs ?? SCRIPT_MS, SCRIPT_MS) })
  }
}

let running = 0
const scripts = new Scripts({
  memoryLimitBytes: SCRIPT_MEMORY,
  acquireWorker: () => {
    if (running >= config.maxTurns) throw new Error(FULL)
    running++
    return () => { running-- }
  },
})

const waiting = new Set<string>()
function stop(script: string): string {
  waiting.add(script)
  if (waiting.size > MAX_WAITING) waiting.delete(waiting.values().next().value!)
  return `${STOPPED_TO_ASK} ${RERUN}`
}

export const longestSleep = (command: string): number => Math.max(0, ...[...command.matchAll(/(?:^|[\s;&|(])sleep\s+(\d+)/g)].map((match) => Number(match[1])))
const LONG_SLEEP_S = 30
const NO_SLEEP = 'Don\'t sleep to wait: it holds your turn open and runs out the clock. Run what you wait for with background: true, as a command that exits once it is done (like: until curl -fs URL | grep -q ready; do sleep 15; done), then end your turn. Its exit wakes you here.'

export const BY_HAND = /(^|[\s;&|("'/])(claude|codex|gemini)\s+([^\s;&|]+\s+)*?(-p|--print|exec)(\s|$)/

const terminal = defineTool({
  name: 'terminal',
  description: 'Run a shell command in your computer, in your home folder. Give a description: one short sentence for your owner, starting with a verb.',
  parameters: {
    type: 'object', additionalProperties: false, required: ['command'],
    properties: { command: { type: 'string' }, description: { type: 'string' }, timeout_seconds: { type: 'number' }, background: { type: 'boolean', description: 'Run it detached and end your turn: its exit wakes you here with its exit code and last lines. To wait for something, run a command that exits once it is done.' } },
  },
  execute: async (args, api, context) => {
    const { agent: bot, org, session } = await originOf(api.conversationId)
    const { command, description = '', timeout_seconds: seconds, background } = args as { command: string; description?: string; timeout_seconds?: number; background?: boolean }
    if (BY_HAND.test(command)) throw new Error('Start Claude Code, Codex and Gemini with delegate (through call_tool), not the terminal: only delegate puts the run\'s row in your reply and follows it with no time limit.')
    if (!background && longestSleep(command) >= LONG_SLEEP_S) throw new Error(NO_SLEEP)
    if (background) {
      const { jobs } = await import('../plugins/computer/jobs.ts')
      const started = await orgScope.run(org, async () => {
        await sleep.awake(bot.id, session)
        return jobs.start({ botId: bot.id, origin: { platform: APP_PLATFORM, chat_id: session }, command, description: description || command.slice(0, 80) })
      })
      return { output: [{ type: 'text' as const, text: started }] }
    }
    const ran = await awaitWithContext(shell({ org, botId: bot.id, threadId: session, command, timeoutMs: seconds ? seconds * 1000 : undefined }), context)
    const text = `${ran.output}${ran.timedOut ? `\n${TOO_LONG}` : ''}\n[exit code ${ran.code}]`
    if (ran.code !== 0) throw new Error(text)
    return { output: [{ type: 'text' as const, text }] }
  },
})

const writeFile = defineTool({
  name: 'write_file',
  description: 'Write a whole text file in your computer, creating its folders. Paths are relative to your home folder.',
  parameters: { type: 'object', additionalProperties: false, required: ['path', 'content'], properties: { path: { type: 'string' }, content: { type: 'string', maxLength: WRITE_MAX } } },
  execute: async (args, api) => {
    const { agent: bot, org, session } = await originOf(api.conversationId)
    const { path, content } = args as { path: string; content: string }
    const quoted = `'${path.replaceAll('\'', '\'\\\'\'')}'`
    const command = `mkdir -p "$(dirname ${quoted})" && printf %s '${Buffer.from(content).toString('base64')}' | base64 -d > ${quoted}`
    const ran = await shell({ org, botId: bot.id, threadId: session, command })
    if (ran.code !== 0) throw new Error(ran.output || `Writing ${path} failed.`)
    return { output: [{ type: 'text' as const, text: `Wrote ${path}.` }] }
  },
})

export function shell({ org, botId, command, timeoutMs, threadId }: { threadId?: string; org: string; botId: string; command: string; timeoutMs?: number }) {
  return orgScope.run(org, async () => {
    await sleep.awake(botId, threadId)
    const left = await chatFiles.stage(botId).catch(() => 1)
    const ran = await agentd.exec({ id: botId, command, timeoutMs })
    return left ? { ...ran, output: `[Some files people sent are still copying into ~/uploads. If one is missing, try again in a minute.]\n${ran.output}` } : ran
  })
}
