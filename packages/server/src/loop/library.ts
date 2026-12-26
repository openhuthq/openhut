import { mkdirSync } from 'node:fs'
import { BACKGROUND_CONTEXT as ctx, awaitWithContext } from '@earendil-works/chord/context'
import { normalizeContext, createModels, createProvider, type Model, type ProviderStreams } from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAICodexResponsesApi } from '@earendil-works/pi-ai/api/openai-codex-responses.lazy'
import { AssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream'
import { CodemodeSandbox, type CodemodeRunOptions } from '@earendil-works/pi-codemode'
import { GenerationTask, Harness, createRegistry, defineExtension, defineTool, hook, type Conversation, type Extension, type ToolRegistration, type ConversationId } from '@earendil-works/pi-durable'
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
import { antigravityApi } from './antigravity-api.ts'

type ModelApi = 'anthropic' | 'openai' | 'codex' | 'antigravity'
const API: Record<ModelApi, string> = { anthropic: 'anthropic-messages', openai: 'openai-completions', codex: 'openai-codex-responses', antigravity: 'google-antigravity' }
const jwtPart = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const CODEX_STAND_IN = `${jwtPart({ alg: 'none' })}.${jwtPart({ 'https://api.openai.com/auth': { chatgpt_account_id: 'openhut' } })}.gateway`
const SERVER_HOST = config.host === '0.0.0.0' ? '127.0.0.1' : config.host
const CONTEXT_WINDOW = 200_000
const MAX_TOKENS = 16_000
const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
const WRITE_MAX = 60_000
const CLAUDE_SEAT = 'sk-ant-oat01-'
const SCRIPT_MS = 600_000
const SCRIPT_MEMORY = 64 * 1024 * 1024
const MAX_WAITING = 1000
const RERUN = 'Approving runs that one call, so before you run the script again, make it skip what is done.'
const NOT_RUN = `Not run: an earlier call in this script waits for approval. ${RERUN}`
const DESCRIBE_SCRIPT = 'Give a description: one short sentence for your owner, starting with a verb.'
const FULL = 'The server already runs as many scripts as it can. Try again in a minute.'

type Origin = { agent: GatewayBot; session: string; org: string }
const origins = new Map<ConversationId, Origin>()
let opened: Promise<{ harness: Harness; database: NodeSqliteDatabase }> | undefined
const models = createModels()

export const library = {
  ctx,

  harness: async (): Promise<Harness> => (await (opened ??= open())).harness,

  async conversation({ known, bot, session }: { known: string | null; bot: GatewayBot; session: string }): Promise<Conversation> {
    const harness = await library.harness()
    const found = known ? await harness.conversation(Number(known) as ConversationId, ctx) : undefined
    const conversation = found ?? await harness.createConversation({ ownership: { kind: 'ownerless' } }, ctx)
    origins.set(conversation.id, { agent: bot, session, org: orgScope.current() })
    return conversation
  },

  async forget(botId: string): Promise<void> {
    const rows = await db.selectFrom('loop_session').select('session').where('agent_id', '=', botId).execute()
    if (!rows.length) return
    const { harness, database } = await (opened ??= open())
    for (const id of rows.map((row) => Number(row.session) as ConversationId)) {
      await (await harness.conversation(id, ctx))?.abort(ctx)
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

  model({ botId, token, slots }: { botId: string; token: string; slots: Slots }) {
    const { id, baseUrl, spec, streams, key } = modelParts(botId, token, slots)
    models.setProvider(createProvider({
      id, baseUrl, models: [spec], api: streams,
      auth: { apiKey: { name: 'OpenHut bot token', resolve: async () => ({ auth: { apiKey: key }, source: 'openhut' }) } },
    }))
    return { provider: id, modelId: spec.id }
  },
}

function modelParts(botId: string, token: string, slots: Slots) {
  const slot = slots.primary
  const id = `openhut-${botId}`
  const gateway = config.cloud ? `http://${SERVER_HOST}:${config.port}/gateway` : `http://127.0.0.1:${config.gatewayPort}`
  const { api, baseUrl, model } = routeOf({ gateway, slot })
  const key = api === 'anthropic' ? `${CLAUDE_SEAT}${token}` : api === 'codex' ? CODEX_STAND_IN : token
  const spec = {
    id: model, name: model, api: API[api], provider: id, baseUrl,
    input: ['text', 'image'], cost: COST, reasoning: api !== 'openai', ...api === 'anthropic' && { compat: { forceAdaptiveThinking: true } }, thinkingLevelMap: { xhigh: 'xhigh' }, contextWindow: slot.contextLength ?? CONTEXT_WINDOW, maxTokens: MAX_TOKENS,
  } as Model<string>
  const streams = streamsOf({ api, token })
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
    hooks: [hook(GenerationTask, { beforeRequest: ({ messages }) => ({ messages: messages.map(withCompleteImages) }) })],
  }))
  registry.install(codemode(createCodemodeExtension({ sandbox: scripts, models: false })))
  const harness = await Harness.open(storage, { models, registry, identity: { attribution: null } }, ctx)
  harness.resume()
  return { harness, database }
}

export function codemode(extension: Extension): Extension {
  const described = (tool: ToolRegistration) => {
    const parameters = tool.parameters as { properties: object }
    return { ...tool, description: `${tool.description}\n\n${DESCRIBE_SCRIPT}`, parameters: { ...parameters, properties: { ...parameters.properties, description: { type: 'string', description: DESCRIBE_SCRIPT } } } }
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
  if (api === 'antigravity') return antigravityApi({ token })
  return codexStreams(token)
}

const codexFailure = z.object({ error: z.object({ code: z.string().nullish(), type: z.string().nullish() }) })

async function codexLimit(response: Response) {
  const error = codexFailure.safeParse(await response.json().catch(() => null)).data?.error
  switch (error?.code || error?.type) {
    case 'usage_limit_reached': return undefined // Keep the SDK's plan and reset time.
    case 'usage_not_included': return 'This request is not included in your ChatGPT plan.'
    case 'rate_limit_exceeded': return 'ChatGPT rate limit reached. Try again later.'
    default: return response.status === 429 ? 'ChatGPT rejected the request (HTTP 429). Try again later.' : undefined
  }
}

export function codexStreams(token: string): ProviderStreams {
  const codex = openAICodexResponsesApi()
  // pi-ai uses the original response for retry decisions but collapses distinct
  // errors into a quota message. Only replace the final error, per request.
  const wrap = (stream: ProviderStreams['stream']): ProviderStreams['stream'] => (model, context, options) => {
    let limit: Promise<string | undefined> | undefined
    const fetchAs = async (url: string | URL | Request, init?: RequestInit) => {
      limit = undefined
      const headers = new Headers(init?.headers)
      headers.set('authorization', `Agent ${token}`)
      headers.delete('chatgpt-account-id')
      const response = await fetch(url, { ...init, headers })
      if (!response.ok) limit = codexLimit(response.clone())
      return response
    }
    const output = new AssistantMessageEventStream()
    const source = stream(model, context, { ...options, transport: 'sse', fetch: fetchAs, onPayload: verbose(options?.onPayload) })
    async function forward() {
      for await (const event of source) {
        if (event.type === 'error' && event.reason === 'error' && limit) {
          const message = await limit
          if (message) event.error.errorMessage = message
        }
        output.push(event)
      }
      output.end()
    }
    void forward()
    return output
  }
  return { ...codex, stream: wrap(codex.stream), streamSimple: wrap(codex.streamSimple) }
}

type OnPayload = (payload: unknown, model: Model<string>) => unknown
export const verbose = (inner: OnPayload | undefined): OnPayload => async (payload, model) => {
  const body = (await inner?.(payload, model)) ?? payload
  return body && typeof body === 'object' ? { ...body, text: { ...(body as { text?: object }).text, verbosity: 'medium' } } : body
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
    execute: async (args, api) => {
      const script = api.callId.includes('/') ? api.callId.slice(0, api.callId.lastIndexOf('/')) : ''
      if (waiting.has(script)) throw new Error(NOT_RUN)
      const { agent: bot, session, org } = await originOf(api.conversationId)
      const result = await orgScope.run(org, () => tool.run(args as never, { bot, origin: { platform: APP_PLATFORM, chat_id: session } }))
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
  return `Stopped this script at its first approval. ${RERUN}`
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
    if (BY_HAND.test(command)) throw new Error('Start Claude Code, Codex and Gemini with delegate (through call_tool), not the terminal: only delegate puts the run\'s card in the chat and follows it with no time limit.')
    if (!background && longestSleep(command) >= LONG_SLEEP_S) throw new Error(NO_SLEEP)
    if (background) {
      const { jobs } = await import('../plugins/computer/jobs.ts')
      const started = await orgScope.run(org, async () => {
        await sleep.awake(bot.id)
        return jobs.start({ botId: bot.id, origin: { platform: APP_PLATFORM, chat_id: session }, command, description: description || command.slice(0, 80) })
      })
      return { output: [{ type: 'text' as const, text: started }] }
    }
    const ran = await awaitWithContext(shell({ org, botId: bot.id, command, timeoutMs: seconds ? seconds * 1000 : undefined }), context)
    const text = `${ran.output}${ran.timedOut ? '\n[stopped: the command ran too long]' : ''}\n[exit code ${ran.code}]`
    if (ran.code !== 0) throw new Error(text)
    return { output: [{ type: 'text' as const, text }] }
  },
})

const writeFile = defineTool({
  name: 'write_file',
  description: 'Write a whole text file in your computer, creating its folders. Paths are relative to your home folder.',
  parameters: { type: 'object', additionalProperties: false, required: ['path', 'content'], properties: { path: { type: 'string' }, content: { type: 'string', maxLength: WRITE_MAX } } },
  execute: async (args, api) => {
    const { agent: bot, org } = await originOf(api.conversationId)
    const { path, content } = args as { path: string; content: string }
    const quoted = `'${path.replaceAll('\'', '\'\\\'\'')}'`
    const command = `mkdir -p "$(dirname ${quoted})" && printf %s '${Buffer.from(content).toString('base64')}' | base64 -d > ${quoted}`
    const ran = await shell({ org, botId: bot.id, command })
    if (ran.code !== 0) throw new Error(ran.output || `Writing ${path} failed.`)
    return { output: [{ type: 'text' as const, text: `Wrote ${path}.` }] }
  },
})

export function shell({ org, botId, command, timeoutMs }: { org: string; botId: string; command: string; timeoutMs?: number }) {
  return orgScope.run(org, async () => {
    await sleep.awake(botId)
    const left = await chatFiles.stage(botId).catch(() => 1)
    const ran = await agentd.exec({ id: botId, command, timeoutMs })
    return left ? { ...ran, output: `[Some files people sent are still copying into ~/uploads. If one is missing, try again in a minute.]\n${ran.output}` } : ran
  })
}
