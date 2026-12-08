import { client, methods, PROTOCOL_VERSION, RequestError, type ContentBlock, type McpServer, type NewSessionRequest, type RequestPermissionRequest, type SessionUpdate, type Stream } from '@agentclientprotocol/sdk'
import type { ChatEvent } from '../core/agent.ts'

const NOT_FOUND = -32002

const RESUMES = 2
const REOPEN_MS = 90_000
const CONTINUE = 'The connection to you dropped while you were working. Continue the task from where you stopped, without repeating finished steps.'

export type Pipe = { stream: Stream; close: () => void }
export type Turn = {
  open: () => Promise<Pipe>
  cwd: string
  mcpServers: McpServer[]
  system: string
  session: string | null
  prompt: ContentBlock[]
  signal: AbortSignal
  started: (session: string) => Promise<unknown>
}

export async function* acpTurn(turn: Turn): AsyncGenerator<ChatEvent> {
  let session = turn.session
  let prompt = turn.prompt
  const started = async (id: string) => {
    session = id
    await turn.started(id)
  }
  for (let resumes = 0; ; resumes++) {
    const pipe = resumes ? await reopen(turn) : await turn.open()
    if (!pipe) return yield { type: 'dropped' }
    let dropped = false
    for await (const event of once({ ...turn, ...pipe, session, prompt, started })) {
      if (event.type === 'dropped' && session && resumes < RESUMES) {
        dropped = true
        break
      }
      yield event
    }
    if (!dropped) return
    yield { type: 'status', text: 'Reconnecting to the agent' }
    prompt = [{ type: 'text', text: CONTINUE }]
  }
}

async function reopen({ open, signal }: Turn): Promise<Pipe | undefined> {
  const until = Date.now() + REOPEN_MS
  while (Date.now() < until) {
    signal.throwIfAborted()
    const pipe = await open().catch(() => undefined)
    if (pipe) return pipe
    await new Promise((done) => setTimeout(done, 3000))
  }
  return undefined
}

async function* once({ stream, close, cwd, mcpServers, system, session, prompt, signal, started }: Omit<Turn, 'open'> & Pipe): AsyncGenerator<ChatEvent> {
  const queue: ChatEvent[] = []
  let wake = () => {}
  let over = false
  const push = (event: ChatEvent) => {
    queue.push(event)
    wake()
  }
  const app = client({ name: 'openhut' })
    .onNotification(methods.client.session.update, ({ params }) => {
      const event = eventOf(params.update)
      if (event) push(event)
    })
    .onRequest(methods.client.session.requestPermission, ({ params }) => allow(params))
  const stop = () => close()
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) stop()
  const run = app.connectWith(stream, async (acp) => {
    await acp.request(methods.agent.initialize, { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
    const setup: NewSessionRequest = { cwd, mcpServers, systemPrompt: { mode: 'append', content: [{ type: 'text', text: system }] } }
    const resumed = session && await acp.request(methods.agent.session.resume, { ...setup, sessionId: session }).then(() => session, (err: unknown) => {
      if (err instanceof RequestError && err.code === NOT_FOUND) return null
      throw err
    })
    const sessionId = resumed || (await acp.request(methods.agent.session.new, setup)).sessionId
    if (sessionId !== session) await started(sessionId)
    return (await acp.request(methods.agent.session.prompt, { sessionId, prompt })).stopReason
  }).then(
    (finish) => push({ type: 'done', finish, ended: true }),
    (err: unknown) => push(err instanceof RequestError ? { type: 'error', message: err.message, lost: false } : { type: 'dropped' }),
  ).finally(() => {
    over = true
    wake()
  })
  try {
    for (;;) {
      const next = queue.shift()
      if (next) {
        if (next.type === 'dropped') signal.throwIfAborted()
        yield next
        if (next.type === 'done' || next.type === 'error' || next.type === 'dropped') return
        continue
      }
      if (over) return
      await new Promise<void>((resolve) => { wake = resolve })
    }
  } finally {
    signal.removeEventListener('abort', stop)
    close()
    await run
  }
}

function eventOf(update: SessionUpdate): ChatEvent | undefined {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk':
      return update.content.type === 'text' ? { type: 'text', delta: update.content.text } : undefined
    case 'agent_thought_chunk':
      return update.content.type === 'text' ? { type: 'reasoning', delta: update.content.text } : undefined
    case 'tool_call':
    case 'tool_call_update': {
      const meta = update._meta?.claudeCode
      const tool = isRecord(meta) && typeof meta.toolName === 'string' ? meta.toolName : update.title ?? undefined
      const input = isRecord(update.rawInput) ? update.rawInput : {}
      const label = typeof input.name === 'string' ? input.name : update.title ?? undefined
      return { type: 'tool', progress: { tool, toolCallId: update.toolCallId, status: update.status, label, ...typeof input.description === 'string' && { description: input.description } } }
    }
    default:
      return undefined
  }
}

function allow(request: RequestPermissionRequest) {
  const option = request.options.find((each) => each.kind === 'allow_always') ?? request.options.find((each) => each.kind === 'allow_once')
  return option ? { outcome: { outcome: 'selected' as const, optionId: option.optionId } } : { outcome: { outcome: 'cancelled' as const } }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
