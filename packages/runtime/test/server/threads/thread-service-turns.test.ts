import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import Fastify from 'fastify'
import { validatorCompiler } from 'fastify-type-provider-zod'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadController } from '../../../src/server/threads/thread-controller.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { HERE } from '../../../src/server/team/home.ts'
import { useFakeRecords } from '../agents/records-fake.ts'

await migrate()
const WS = 'ws_turnctl'
useFakeRecords({ by: HERE })
await db.insertInto('person').values([{ id: 'usr_chatownr', email: 'owner@example.com', name: 'Olive', role: 'owner', removed_at: null }]).execute()

const hermes = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', async () => {
    if (!req.url?.includes('/chat/completions') || String(req.headers['x-hermes-session-id']).endsWith('.title')) return res.writeHead(404).end()
    const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (JSON.parse(raw || '{}').messages?.length) await new Promise((resolve) => { res.on('close', resolve); setTimeout(resolve, 4000) })
    if (!res.writableEnded && !res.destroyed) res.end(`${chunk('Held.')}data: [DONE]\n\n`)
  })
})
await new Promise<void>((resolve) => hermes.listen(0, '127.0.0.1', resolve))
config.agentApi = `http://127.0.0.1:${(hermes.address() as AddressInfo).port}`

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
await app.register(threadController, { prefix: '/api/threads' })
const as = () => ({ authorization: 'Bearer test-key' })

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const lead = 'ag_turnlead'
const other = 'ag_turnothr'
async function pair(): Promise<string> {
  await db.insertInto('agent').values([
    { id: lead, name: 'Lead', owner_id: 'usr_chatownr', instructions: '# Lead', model: 'sonnet', net: 81, channel_key: seal('k'.repeat(48)), wanted: 'running', workspace: WS },
    { id: other, name: 'Other', owner_id: 'usr_chatownr', instructions: '# Other', model: 'sonnet', net: 82, channel_key: seal('k'.repeat(48)), wanted: 'running', workspace: WS },
  ]).onConflict((conflict) => conflict.column('id').doNothing()).execute()
  const threadId = await threadService.open({ agentId: lead, title: 'Turns', origin: { platform: 'app', label: 'OpenHut' } })
  await threadService.add({ threadId, messages: [{ id: threadService.inboundId({ threadId, at: new Date(), ref: `turns${Math.random()}` }), role: 'user', parts: [{ type: 'text', text: 'hold me' }], metadata: { author: 'mo@example.com', to: [lead, other] } }] })
  return threadId
}
const view = async (threadId: string) => (await app.inject({ method: 'GET', url: `/api/threads/${threadId}`, headers: as() })).json() as { turns: { agentId: string; state: string }[]; messages: { id: string; role: string; parts: { type: string; text?: string }[]; metadata?: { agentId?: string } }[] }
const stop = (threadId: string, agentId?: string) => app.inject({ method: 'POST', url: `/api/threads/${threadId}/stop${agentId ? `?agentId=${agentId}` : ''}`, headers: as() })
const replyOf = async (threadId: string, agentId: string) => (await view(threadId)).messages.find((message) => message.role === 'assistant' && (message.metadata?.agentId ?? lead) === agentId)
const retry = async (threadId: string, agentId: string) => {
  const messageId = (await replyOf(threadId, agentId))?.id
  return { sent: app.inject({ method: 'POST', url: `/api/threads/${threadId}/retry`, headers: as(), payload: { messageId } }) }
}
const settled = async (threadId: string) => { for (let tries = 0; tries < 100 && (await view(threadId)).turns.length; tries++) await pause(20) }
const rows = async (threadId: string) => (await view(threadId)).messages.filter((message) => message.role === 'assistant').map((message) => `${message.metadata?.agentId === other ? 'other' : 'lead'}:${message.parts.some((part) => part.type === 'text') ? 'answered' : 'stopped'}`)

const SEQUENCES: { name: string; steps: (threadId: string, running: Promise<unknown>[]) => Promise<void>; rows: string[] }[] = [
  {
    name: 'stop one while both start, then retry it while the other still starts; it shows queued or running at once',
    steps: async (threadId, running) => {
      await stop(threadId, other)
      for (let tries = 0; tries < 100 && !(await rows(threadId)).length; tries++) await pause(20)
      assert.deepEqual(await rows(threadId), ['other:stopped'])
      running.push((await retry(threadId, other)).sent)
      await pause(100)
      assert.deepEqual(await rows(threadId), [])
      await stop(threadId)

    },
    rows: ['lead:stopped', 'other:stopped'],
  },
  {
    name: 'stop all then nothing starts again until a person acts',
    steps: async (threadId) => {
      await stop(threadId)
      await pause(300)
      assert.deepEqual((await view(threadId)).turns, [])
      await settled(threadId)
      assert.equal(((await view(threadId)) as unknown as { status: string | null }).status, 'stopped')
    },
    rows: ['lead:stopped', 'other:stopped'],
  },
  {
    name: 'retry, then stop all within half a second: the retried turn ends stopped and nothing keeps running',
    steps: async (threadId, running) => {
      await stop(threadId)
      await settled(threadId)
      running.push((await retry(threadId, other)).sent)
      await pause(100)
      await stop(threadId)
    },
    rows: ['lead:stopped', 'other:stopped'],
  },
  {
    name: 'retry with a stopped sibling reruns only that agent; the sibling row stays once, in place',
    steps: async (threadId) => {
      await stop(threadId, other)
      await stop(threadId)
      await settled(threadId)
      const kept = await replyOf(threadId, lead)
      const order = async () => (await view(threadId)).messages.filter((message) => message.role === 'assistant').map((message) => message.metadata?.agentId === other ? 'other' : 'lead')
      const before = await order()
      const answered = (await (await retry(threadId, other)).sent).json() as { messages?: unknown[] }
      assert.ok(Array.isArray(answered.messages))
      await settled(threadId)
      assert.equal((await replyOf(threadId, lead))?.id, kept?.id)
      assert.deepEqual(await order(), before)
    },
    rows: ['other:answered', 'lead:stopped'],
  },
  {
    name: 'retry and stop all arriving in the same tick: the stop wins and nothing keeps running',
    steps: async (threadId, running) => {
      await stop(threadId)
      await settled(threadId)
      const messageId = (await replyOf(threadId, other))?.id
      const retried = app.inject({ method: 'POST', url: `/api/threads/${threadId}/retry`, headers: as(), payload: { messageId } })
      const stopped = stop(threadId)
      running.push(retried, stopped)
      await Promise.all([retried, stopped])
    },
    rows: ['lead:stopped', 'other:stopped'],
  },
  {
    name: 'retry, then stop all once the retried turn is queued: the stop wins',
    steps: async (threadId, running) => {
      await stop(threadId)
      await settled(threadId)
      running.push((await retry(threadId, other)).sent)
      for (let tries = 0; tries < 50 && !(await view(threadId)).turns.length; tries++) await pause(5)
      await stop(threadId)
    },
    rows: ['lead:stopped', 'other:stopped'],
  },
]

for (const sequence of SEQUENCES) {
  test(sequence.name, async () => {
    const threadId = await pair()
    const running: Promise<unknown>[] = [threadService.answer({ threadId, agentId: lead }).catch(() => undefined), threadService.answer({ threadId, agentId: other }).catch(() => undefined)]
    await pause(80)
    await sequence.steps(threadId, running)
    await Promise.allSettled(running)
    await settled(threadId)
    assert.deepEqual((await view(threadId)).turns, [])
    assert.deepEqual((await rows(threadId)).sort(), [...sequence.rows].sort())
  })
}

test('stop all ends a turn queued behind the same agent in another thread at once', async () => {
  const busy = await pair()
  const elsewhere = threadService.answer({ threadId: busy, agentId: lead }).catch(() => undefined)
  await pause(80)
  const threadId = await pair()
  const queued = threadService.answer({ threadId, agentId: lead }).catch(() => undefined)
  await pause(80)
  assert.deepEqual((await view(threadId)).turns.map(({ agentId, state }) => ({ agentId, state })), [{ agentId: lead, state: 'queued' }])
  const started = Date.now()
  await stop(threadId)
  await queued
  assert.ok(Date.now() - started < 1000)
  assert.deepEqual(await rows(threadId), ['lead:stopped'])
  assert.ok((await view(busy)).turns.length > 0)
  await stop(busy)
  await elsewhere
})

test.after(() => { hermes.close(); return app.close() })
