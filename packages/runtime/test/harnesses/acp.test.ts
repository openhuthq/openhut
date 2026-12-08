import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agent, methods, ndJsonStream, RequestError } from '@agentclientprotocol/sdk'
import type { ChatEvent } from '../../src/core/agent.ts'
import { acpTurn } from '../../src/harnesses/acp.ts'

type Seen = { method: string; params: unknown }

function fake({ known = [], prompt }: { known?: string[]; prompt: (x: { sessionId: string; notify: (update: object) => Promise<void>; ask: () => Promise<unknown> }) => Promise<string> }) {
  const up = new TransformStream<Uint8Array, Uint8Array>()
  const down = new TransformStream<Uint8Array, Uint8Array>()
  const seen: Seen[] = []
  const app = agent({ name: 'fake' })
    .onRequest(methods.agent.initialize, ({ params }) => { seen.push({ method: 'initialize', params }); return { protocolVersion: params.protocolVersion } })
    .onRequest(methods.agent.session.new, ({ params }) => { seen.push({ method: 'new', params }); return { sessionId: 'fresh-1' } })
    .onRequest(methods.agent.session.resume, ({ params }) => {
      seen.push({ method: 'resume', params })
      if (!known.includes(params.sessionId)) throw RequestError.resourceNotFound(params.sessionId)
      return {}
    })
    .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
      seen.push({ method: 'prompt', params })
      const notify = (update: object) => client.notify(methods.client.session.update, { sessionId: params.sessionId, update } as never)
      const ask = () => client.request(methods.client.session.requestPermission, {
        sessionId: params.sessionId, toolCall: { toolCallId: 't1' },
        options: [{ optionId: 'no', name: 'No', kind: 'reject_once' }, { optionId: 'yes', name: 'Yes', kind: 'allow_once' }],
      })
      return { stopReason: await prompt({ sessionId: params.sessionId, notify, ask }) as 'end_turn' }
    })
  const connection = app.connect(ndJsonStream(down.writable, up.readable))
  const client = ndJsonStream(up.writable, down.readable)
  const close = () => {
    void connection.close?.()
    void up.writable.close().catch(() => undefined)
    void down.writable.close().catch(() => undefined)
  }
  return { client, close, seen }
}

async function run({ io, session = null, signal = new AbortController().signal, next = [] }: { io: ReturnType<typeof fake>; session?: string | null; signal?: AbortSignal; next?: ReturnType<typeof fake>[] }) {
  const pipes = [io, ...next]
  const started: string[] = []
  const events: ChatEvent[] = []
  for await (const event of acpTurn({
    open: async () => { const pipe = pipes.shift(); if (!pipe) throw new Error('gone'); return { stream: pipe.client, close: pipe.close } }, cwd: '/opt/data/home', system: 'Be brief.', session, signal,
    mcpServers: [{ type: 'http', name: 'openhut', url: 'http://gw/api/v1/mcp', headers: [{ name: 'Authorization', value: 'Agent t' }] }],
    prompt: [{ type: 'text', text: 'hi' }],
    started: async (id) => { started.push(id) },
  })) events.push(event)
  return { started, events }
}

test('a first turn starts a session with our MCP server and system note, streams text and tools, and saves the session id', async () => {
  const io = fake({ prompt: async ({ notify }) => {
    await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hel' } })
    await notify({ sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'call_tool', status: 'pending', rawInput: { name: 'github_list_issues' }, _meta: { claudeCode: { toolName: 'mcp__openhut__call_tool' } } })
    await notify({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed' })
    await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'lo' } })
    return 'end_turn'
  } })
  const { started, events } = await run({ io })
  assert.deepEqual(started, ['fresh-1'])
  assert.deepEqual(events, [
    { type: 'text', delta: 'Hel' },
    { type: 'tool', progress: { tool: 'mcp__openhut__call_tool', toolCallId: 'c1', status: 'pending', label: 'github_list_issues' } },
    { type: 'tool', progress: { tool: undefined, toolCallId: 'c1', status: 'completed', label: undefined } },
    { type: 'text', delta: 'lo' },
    { type: 'done', finish: 'end_turn', ended: true },
  ])
  const created = io.seen.find((each) => each.method === 'new')?.params as { cwd: string; mcpServers: { url: string }[]; systemPrompt: { content: { text: string }[] } }
  assert.equal(created.cwd, '/opt/data/home')
  assert.equal(created.mcpServers[0].url, 'http://gw/api/v1/mcp')
  assert.equal(created.systemPrompt.content[0].text, 'Be brief.')
  const { clientCapabilities } = io.seen.find((each) => each.method === 'initialize')?.params as { clientCapabilities: { fs: object; terminal: boolean } }
  assert.deepEqual([clientCapabilities.fs, clientCapabilities.terminal], [{ readTextFile: false, writeTextFile: false }, false])
})

test('a known session is resumed with the MCP servers again, and nothing new is saved', async () => {
  const io = fake({ known: ['s-old'], prompt: async ({ notify }) => { await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'again' } }); return 'end_turn' } })
  const { started, events } = await run({ io, session: 's-old' })
  assert.deepEqual(started, [])
  assert.deepEqual(io.seen.map((each) => each.method), ['initialize', 'resume', 'prompt'])
  assert.equal((io.seen[1].params as { mcpServers: unknown[] }).mcpServers.length, 1)
  assert.deepEqual(events.at(-1), { type: 'done', finish: 'end_turn', ended: true })
})

test('a session the harness lost starts fresh and is saved', async () => {
  const io = fake({ prompt: async () => 'end_turn' })
  const { started } = await run({ io, session: 'gone' })
  assert.deepEqual(io.seen.map((each) => each.method), ['initialize', 'resume', 'new', 'prompt'])
  assert.deepEqual(started, ['fresh-1'])
})

test('permission requests are allowed, since the container is the sandbox', async () => {
  let answer: unknown
  const io = fake({ prompt: async ({ ask }) => { answer = await ask(); return 'end_turn' } })
  await run({ io })
  assert.deepEqual(answer, { outcome: { outcome: 'selected', optionId: 'yes' } })
})

test('an agent error ends the turn with that error', async () => {
  const io = fake({ prompt: async () => { throw RequestError.internalError(undefined, 'API Error: 401 invalid x-api-key') } })
  const { events } = await run({ io })
  assert.equal(events.at(-1)?.type, 'error')
  assert.match((events.at(-1) as { message: string }).message, /401/)
})

test('a pipe that closes mid-turn (box restarted) reconnects, resumes the same session and asks it to continue', async () => {
  const io = fake({ prompt: async ({ notify }) => {
    await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'partial' } })
    setTimeout(io.close, 10)
    return new Promise<string>(() => {})
  } })
  const again = fake({ known: ['fresh-1'], prompt: async ({ notify }) => {
    await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: ' rest' } })
    return 'end_turn'
  } })
  const { events, started } = await run({ io, next: [again] })
  assert.deepEqual(events, [{ type: 'text', delta: 'partial' }, { type: 'status', text: 'Reconnecting to the agent' }, { type: 'text', delta: ' rest' }, { type: 'done', finish: 'end_turn', ended: true }])
  assert.deepEqual(started, ['fresh-1'])
  assert.equal(again.seen.find((each) => each.method === 'resume') !== undefined, true)
  assert.match(JSON.stringify(again.seen.find((each) => each.method === 'prompt')?.params), /connection to you dropped/)
})

test('a pipe that closes before any session exists ends the turn as dropped', async () => {
  const io = fake({ prompt: async () => 'end_turn' })
  io.close()
  const { events } = await run({ io })
  assert.deepEqual(events, [{ type: 'dropped' }])
})

test('stop closes the pipe and throws the abort', async () => {
  const stopped = new AbortController()
  let closed = false
  const io = fake({ prompt: async () => {
    setTimeout(() => stopped.abort(new Error('Stopped.')), 10)
    return new Promise<string>(() => {})
  } })
  const close = io.close
  io.close = () => { closed = true; close() }
  await assert.rejects(run({ io, signal: stopped.signal }), /Stopped/)
  assert.equal(closed, true)
})
