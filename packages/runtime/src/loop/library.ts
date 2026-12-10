import { mkdirSync } from 'node:fs'
import { BACKGROUND_CONTEXT as ctx, awaitWithContext } from '@earendil-works/chord/context'
import { createModels, createProvider, type Model, type ProviderStreams } from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAICodexResponsesApi } from '@earendil-works/pi-ai/api/openai-codex-responses.lazy'
import { Harness, createRegistry, defineExtension, defineTool, type Conversation, type ConversationId } from '@earendil-works/pi-durable'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'
import * as z from 'zod'
import { APP_PLATFORM } from '../core/plugin.ts'
import { plugins } from '../core/plugins.ts'
import { GENERIC } from '../core/skills.ts'
import type { GatewayAgent } from '../server/agents/agent-service.ts'
import { providers } from '../plugins/models/providers/index.ts'
import type { Slots } from '../plugins/models/model-slots.ts'
import { sleep } from '../server/agents/sleep.ts'
import { agentd } from '../server/platform/agentd.ts'
import { config } from '../server/platform/config.ts'
import { db } from '../server/platform/db.ts'
import { orgScope } from '../server/platform/org-scope.ts'

type ModelApi = 'anthropic' | 'openai' | 'codex'
const API: Record<ModelApi, string> = { anthropic: 'anthropic-messages', openai: 'openai-completions', codex: 'openai-codex-responses' }
const jwtPart = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const CODEX_STAND_IN = `${jwtPart({ alg: 'none' })}.${jwtPart({ 'https://api.openai.com/auth': { chatgpt_account_id: 'openhut' } })}.gateway`
const SERVER_HOST = config.host === '0.0.0.0' ? '127.0.0.1' : config.host
const CONTEXT_WINDOW = 200_000
const MAX_TOKENS = 16_000
const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
const WRITE_MAX = 60_000
const CLAUDE_SEAT = 'sk-ant-oat01-'

type Origin = { agent: GatewayAgent; session: string; org: string }
const origins = new Map<ConversationId, Origin>()
let opened: Promise<Harness> | undefined
const models = createModels()

export const library = {
  ctx,

  harness: (): Promise<Harness> => opened ??= open(),

  async conversation({ known, agent, session }: { known: string | null; agent: GatewayAgent; session: string }): Promise<Conversation> {
    const harness = await library.harness()
    const found = known ? await harness.conversation(Number(known) as ConversationId, ctx) : undefined
    const conversation = found ?? await harness.createConversation({ ownership: { kind: 'ownerless' } }, ctx)
    origins.set(conversation.id, { agent, session, org: orgScope.current() })
    return conversation
  },

  model({ agentId, token, slots }: { agentId: string; token: string; slots: Slots }) {
    const slot = slots.primary
    const id = `openhut-${agentId}`
    const gateway = config.cloud ? `http://${SERVER_HOST}:${config.port}/gateway` : `http://127.0.0.1:${config.gatewayPort}`
    const { api, baseUrl, model } = routeOf({ gateway, slot })
    const key = api === 'anthropic' ? `${CLAUDE_SEAT}${token}` : api === 'codex' ? CODEX_STAND_IN : token
    const spec = {
      id: model, name: model, api: API[api], provider: id, baseUrl,
      input: ['text', 'image'], cost: COST, reasoning: api !== 'openai', ...api === 'anthropic' && { compat: { forceAdaptiveThinking: true } }, thinkingLevelMap: { xhigh: 'xhigh' }, contextWindow: slot.contextLength ?? CONTEXT_WINDOW, maxTokens: MAX_TOKENS,
    } as Model<string>
    const streams = streamsOf({ api, token })
    models.setProvider(createProvider({
      id, baseUrl, models: [spec], api: streams,
      auth: { apiKey: { name: 'OpenHut agent token', resolve: async () => ({ auth: { apiKey: key }, source: 'openhut' }) } },
    }))
    return { provider: id, modelId: model }
  },
}

async function open(): Promise<Harness> {
  mkdirSync(config.dataDir, { recursive: true })
  const storage = await openNodeSqliteStorage(`${config.dataDir}/loop.sqlite`)
  const registry = createRegistry()
  registry.install(defineExtension({ name: 'openhut', tools: [...openhutTools(), terminal, writeFile] }))
  const harness = await Harness.open(storage, { models, registry, identity: { attribution: null } }, ctx)
  harness.resume()
  return harness
}

function routeOf({ gateway, slot }: { gateway: string; slot: Slots['primary'] }): { api: ModelApi; baseUrl: string; model: string } {
  if (config.modelMode === 'test') return { api: 'openai', baseUrl: `${gateway}/test-llm/v1`, model: `openhut-test-${slot.model}` }
  const provider = providers[slot.provider]
  if (provider.id === 'claude') return { api: 'anthropic', baseUrl: `${gateway}/u/anthropic`, model: provider.route({ gateway, model: slot.model }).model }
  if (provider.id === 'codex') return { api: 'codex', baseUrl: `${gateway}/u/codex`, model: slot.model }
  const route = provider.route({ gateway, model: slot.model })
  if (!route.baseUrl) throw new Error(`${provider.id} models don't run in the OpenHut loop yet. Pick another model.`)
  return { api: 'openai', baseUrl: route.baseUrl, model: route.model }
}

function streamsOf({ api, token }: { api: ModelApi; token: string }): ProviderStreams {
  if (api === 'anthropic') return anthropicMessagesApi()
  if (api === 'openai') return openAICompletionsApi()
  const codex = openAICodexResponsesApi()
  const fetchAs = (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    headers.set('authorization', `Agent ${token}`)
    headers.delete('chatgpt-account-id')
    return fetch(url, { ...init, headers })
  }
  return {
    ...codex,
    stream: (model, context, options) => codex.stream(model, context, { ...options, transport: 'sse', fetch: fetchAs, onPayload: verbose(options?.onPayload) }),
    streamSimple: (model, context, options) => codex.streamSimple(model, context, { ...options, transport: 'sse', fetch: fetchAs, onPayload: verbose(options?.onPayload) }),
  }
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
    .select(['agent.id', 'agent.owner_id', 'agent.net', 'agent.profile', 'loop_session.key', 'loop_session.org_id'])
    .where('loop_session.session', '=', String(id)).executeTakeFirst())
  if (!row) throw new Error('This conversation has no agent any more.')
  const origin = { agent: { id: row.id, owner_id: row.owner_id, net: row.net, profile: row.profile }, session: row.key, org: row.org_id }
  origins.set(id, origin)
  return origin
}

function openhutTools() {
  return plugins().flatMap((plugin) => Object.entries(plugin.tools ?? {}).filter(([name]) => GENERIC.has(name)).map(([name, tool]) => defineTool({
    name,
    description: tool.description,
    parameters: z.toJSONSchema(z.object(tool.input), { io: 'input' }) as object,
    execute: async (args, api) => {
      const { agent, session, org } = await originOf(api.conversationId)
      const result = await orgScope.run(org, () => tool.run(args as never, { agent, origin: { platform: APP_PLATFORM, chat_id: session } }))
      const { text, isError } = typeof result === 'string' ? { text: result, isError: false } : result
      if (isError) throw new Error(text)
      return { output: [{ type: 'text' as const, text }] }
    },
  })))
}

export const BY_HAND = /(^|[\s;&|("'/])(claude|codex)\s+([^\s;&|]+\s+)*?(-p|--print|exec)(\s|$)/

const terminal = defineTool({
  name: 'terminal',
  description: 'Run a shell command in your computer, in your home folder. Give a description: one short sentence for your owner, starting with a verb.',
  parameters: {
    type: 'object', additionalProperties: false, required: ['command'],
    properties: { command: { type: 'string' }, description: { type: 'string' }, timeout_seconds: { type: 'number' } },
  },
  execute: async (args, api, context) => {
    const { agent, org } = await originOf(api.conversationId)
    const { command, timeout_seconds: seconds } = args as { command: string; timeout_seconds?: number }
    if (BY_HAND.test(command)) throw new Error('Start Claude Code with claude_code_run and Codex with codex_run (through call_tool), not the terminal: only they put the run\'s card in the chat and follow it with no time limit.')
    const ran = await awaitWithContext(shell({ org, agentId: agent.id, command, timeoutMs: seconds ? seconds * 1000 : undefined }), context)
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
    const { agent, org } = await originOf(api.conversationId)
    const { path, content } = args as { path: string; content: string }
    const quoted = `'${path.replaceAll('\'', '\'\\\'\'')}'`
    const command = `mkdir -p "$(dirname ${quoted})" && printf %s '${Buffer.from(content).toString('base64')}' | base64 -d > ${quoted}`
    const ran = await shell({ org, agentId: agent.id, command })
    if (ran.code !== 0) throw new Error(ran.output || `Writing ${path} failed.`)
    return { output: [{ type: 'text' as const, text: `Wrote ${path}.` }] }
  },
})

function shell({ org, agentId, command, timeoutMs }: { org: string; agentId: string; command: string; timeoutMs?: number }) {
  return orgScope.run(org, async () => {
    await sleep.awake(agentId)
    return agentd.exec({ id: agentId, command, timeoutMs })
  })
}
