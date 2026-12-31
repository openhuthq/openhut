import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import Fastify from 'fastify'
import websocket from '@fastify/websocket'
import type { WebSocket } from 'ws'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { emit, listen } from '../../../src/server/platform/events.ts'
import { eventsController } from '../../../src/server/platform/events-controller.ts'
import { validatorCompiler } from 'fastify-type-provider-zod'
import type { LiveDown } from '@openhut/common/live.ts'
import { seal, sha } from '../../../src/server/platform/secrets.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { threadController } from '../../../src/server/threads/thread-controller.ts'
import { APP_ORIGIN, threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../people.ts'
import { done, fakeLoop, say, tool } from '../../helpers/fake-loop.ts'

const KEY = { authorization: 'Bearer test-key' }

await migrate()
await addPeople([
  { id: 'usr_liveown', email: 'owner@example.com', name: 'Owner', role: 'owner', removed_at: null },
  { id: 'usr_livemia', email: 'mia@example.com', name: 'Mia', role: 'member', removed_at: null },
  { id: 'usr_livezed', email: 'zed@example.com', name: 'Zed', role: 'member', removed_at: null },
])
await db.insertInto('session').values([
  { id: `ses_${'ohs_livemia'}`, token_hash: sha('ohs_livemia'), account_id: `acc_${'usr_livemia'}`, expires_at: new Date(Date.now() + 600_000) },
  { id: `ses_${'ohs_livezed'}`, token_hash: sha('ohs_livezed'), account_id: `acc_${'usr_livezed'}`, expires_at: new Date(Date.now() + 600_000) },
]).execute()
await db.insertInto('agent').values({ id: 'ag_liveteam', name: 'Teamer', owner_id: 'usr_liveown', instructions: '# Teamer', model: 'sonnet', net: 31, channel_key: seal('k'.repeat(48)), awake: true }).execute()
await db.insertInto('agent_access').values({ agent_id: 'ag_liveteam', member_id: 'usr_livemia', kind: 'use' }).execute()
const MIA = { cookie: 'openhut_session=ohs_livemia' }
const ZED = { cookie: 'openhut_session=ohs_livezed' }

let release = () => {}
fakeLoop(async function* () {
  yield say('Hello ')
  yield say('there.')
  await new Promise<void>((resolve) => { release = resolve })
  yield tool({ tool: 'web_search', label: 'news', toolCallId: 'w', status: 'running' })
  yield say('Done.')
  yield done
})

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
await app.register(websocket)
await app.register(eventsController, { prefix: '/api/events' })
await app.register(threadController, { prefix: '/api/threads' })
await app.ready()
test.after(() => app.close())

test('the event stream is refused without the key and from another site', async () => {
  assert.equal((await closed(await app.injectWS('/api/events'))).code, 4401)
  assert.equal((await closed(await app.injectWS('/api/events', { headers: { ...KEY, origin: 'https://evil.example' } }))).code, 4403)
})

test('a follower hears hello, then only what changed: the object and its id, never the details', async () => {
  const lines: { type: string }[] = []
  const ws = await app.injectWS('/api/events', { headers: KEY }, { onInit: (socket) => socket.on('message', (data) => events(lines, data)) })
  await until(() => lines.length === 1)
  assert.deepEqual(lines[0], { object: 'event', type: 'hello', data: { object: 'computer', id: 'this' } })
  emit({ name: 'invitation.created', target: { type: 'invitation', id: 'inv_1' } })
  emit({ name: 'thread.updated', target: { type: 'thread', id: 'th_1', text: 'a secret message' }, properties: { words: 'private' } })
  await until(() => lines.length === 2)
  assert.deepEqual(lines[1], { object: 'event', type: 'thread.updated', data: { object: 'thread', id: 'th_1' } })
  ws.terminate()
})

test('opening a chat tells only the person who opened it', async () => {
  const heard: Record<string, { type: string }[]> = { mia: [], owner: [] }
  const follow = (who: string, headers: Record<string, string>) => app.injectWS('/api/events', { headers }, { onInit: (socket) => socket.on('message', (data) => events(heard[who], data)) })
  const [mia, owner] = [await follow('mia', MIA), await follow('owner', KEY)]
  await until(() => heard.mia.length === 1 && heard.owner.length === 1)
  await app.inject({ method: 'PATCH', url: '/api/threads/ag_liveteam', headers: MIA, payload: { seen: true } })
  emit({ name: 'thread.updated', target: { type: 'thread', id: 'th_after' } })
  await until(() => heard.mia.length === 3 && heard.owner.length === 2)
  assert.deepEqual([heard.mia[1].type, heard.owner[1].type], ['thread.seen', 'thread.updated'])
  mia.terminate()
  owner.terminate()
})

test('a listener that throws doesn\'t stop the others or fail the write that emitted', async () => {
  listen(() => { throw new Error('broken listener') })
  const lines: { type: string }[] = []
  const ws = await app.injectWS('/api/events', { headers: KEY }, { onInit: (socket) => socket.on('message', (data) => events(lines, data)) })
  await until(() => lines.length === 1)
  assert.doesNotThrow(() => emit({ name: 'agent.updated', target: { type: 'agent', id: 'ag_1' } }))
  await until(() => lines.length === 2)
  assert.equal(lines[1].type, 'agent.updated')
  ws.terminate()
})

test('everyone viewing a thread sees who is there and typing, and the same reply as it streams; others can\'t join', async () => {
  const owner = await follower(KEY)
  const mia = await follower(MIA)
  const zed = await follower(ZED)
  owner.send({ type: 'join', thread: 'ag_liveteam' })
  await until(() => owner.last('presence')?.people.length === 1)
  mia.send({ type: 'join', thread: 'ag_liveteam' })
  await until(() => owner.last('presence')?.people.length === 2)
  assert.deepEqual(owner.last('presence'), { type: 'presence', thread: 'ag_liveteam', people: [
    { id: 'usr_liveown', name: 'Owner', email: 'owner@example.com', state: 'viewing' },
    { id: 'usr_livemia', name: 'Mia', email: 'mia@example.com', state: 'viewing' },
  ], agent: { state: 'idle' } })
  mia.send({ type: 'typing', thread: 'ag_liveteam', on: true })
  await until(() => owner.last('presence')?.people[1].state === 'typing')
  mia.send({ type: 'typing', thread: 'ag_liveteam', on: false })
  await until(() => owner.last('presence')?.people[1].state === 'viewing')

  zed.send({ type: 'join', thread: 'ag_liveteam' })
  await until(() => zed.heard.some((each) => each.type === 'error'))
  assert.deepEqual(zed.heard.find((each) => each.type === 'error'), { type: 'error', thread: 'ag_liveteam', message: 'That chat doesn\'t exist, or you can\'t see it.' })
  assert.equal((await app.inject({ method: 'GET', url: '/api/threads/ag_liveteam/turns/tu_none', headers: ZED })).statusCode, 404)
  const none = await app.inject({ method: 'GET', url: '/api/threads/ag_liveteam/turns/tu_none?offset=-1', headers: MIA })
  assert.deepEqual([none.statusCode, none.headers['stream-closed'], none.json()], [200, 'true', []])

  const sent = app.inject({ method: 'POST', url: '/api/threads/ag_liveteam/messages', headers: KEY, payload: { trigger: 'submit-message', message: { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] } } })
  await until(() => mia.last('presence')?.agent.state === 'replying')
  assert.deepEqual(mia.last('presence')?.agent.answering, ['owner@example.com'])
  release()
  const res = await sent
  assert.equal(res.statusCode, 200)
  assert.equal(res.body, '')
  const turnId = String(res.headers['x-openhut-turn'])
  const replay = await app.inject({ method: 'GET', url: `/api/threads/ag_liveteam/turns/${turnId}?offset=-1`, headers: MIA })
  assert.equal(replay.headers['stream-closed'], 'true')
  assert.match(replay.body, /Hello there\.[\s\S]*Done\./)
  const tail = await app.inject({ method: 'GET', url: `/api/threads/ag_liveteam/turns/${turnId}?offset=${replay.headers['stream-next-offset']}&live=long-poll`, headers: MIA })
  assert.deepEqual([tail.statusCode, tail.headers['stream-closed']], [204, 'true'])
  assert.ok(mia.heard.some((each) => each.type === 'presence' && each.agent.state === 'working' && each.agent.step === 'Searching the web'))
  await until(() => mia.last('presence')?.agent.state === 'idle')

  mia.ws.terminate()
  await until(() => owner.last('presence')?.people.length === 1)
  owner.ws.terminate()
  zed.ws.terminate()
})

test('everyone who can use a bot sees it go working and back without opening the thread; others never see it', async () => {
  const mia = await follower(MIA)
  const zed = await follower(ZED)
  await until(() => mia.last('agents') !== undefined && zed.last('agents') !== undefined)
  assert.deepEqual(mia.last('agents')?.agents.map((each) => [each.id, each.activity, each.threads.length]), [['ag_liveteam', 'idle', 0]])
  assert.equal(typeof mia.last('agents')?.agents[0].status, 'string')
  assert.deepEqual(zed.last('agents')?.agents, [])
  const sent = app.inject({ method: 'POST', url: '/api/threads/ag_liveteam/messages', headers: KEY, payload: { trigger: 'submit-message', message: { id: 'm2', role: 'user', parts: [{ type: 'text', text: 'Again' }] } } })
  await until(() => mia.last('agents')?.agents[0].activity === 'working')
  assert.deepEqual(mia.last('agents')?.agents[0].threads.map((each) => [each.id, each.agent.state]), [['ag_liveteam', 'replying']])
  release()
  assert.equal((await sent).statusCode, 200)
  await until(() => mia.last('agents')?.agents[0].activity === 'idle')
  assert.deepEqual(mia.last('agents')?.agents[0].threads, [])
  assert.deepEqual(zed.heard.filter((each) => each.type === 'agents').flatMap((each) => each.agents), [])
  mia.ws.terminate()
  zed.ws.terminate()
})

test('a bot shows working while its Claude Code or Codex run works, and idle once the run ends', async () => {
  const runId = await threadService.open({ botId: 'ag_liveteam', key: 'run:live', title: 'Run', origin: APP_ORIGIN })
  await db.insertInto('delegation').values({ thread_id: runId, parent_id: 'ag_liveteam', lead_id: 'ag_liveteam', coder: 'codex', status: 'working', reply_id: threadService.inboundId({ threadId: runId, at: new Date('2026-12-30T10:00:00Z'), ref: 'run' }) }).execute()
  const mia = await follower(MIA)
  await until(() => mia.last('agents')?.agents[0]?.activity === 'working')
  assert.deepEqual(mia.last('agents')?.agents[0].threads.map((each) => [each.id, each.agent.state]), [[runId, 'working']])
  assert.equal(mia.last('agents')?.agents[0].threads[0].startedAt, '2026-12-30T10:00:00.000Z', 'its timer counts from its start, not from its last step')
  const status = async (id: string) => (await app.inject({ method: 'GET', url: `/api/threads/${id}`, headers: KEY })).json().status
  assert.deepEqual([await status(runId), await status('ag_liveteam')], ['working', 'working'])
  await db.updateTable('delegation').set({ status: 'paused' }).where('thread_id', '=', runId).execute()
  emit({ name: 'thread.updated', target: { type: 'thread', id: runId, agentId: 'ag_liveteam' } })
  await until(() => mia.last('agents')?.agents[0]?.activity === 'idle')
  assert.notEqual(await status(runId), 'working')
  await db.deleteFrom('delegation').where('thread_id', '=', runId).execute()
  mia.ws.terminate()
})

test('an open ask shows as waiting only to who can answer it: the owner, not a teammate who uses the bot', async () => {
  await db.insertInto('ask').values({ id: 'ask_liveowner', agent_id: 'ag_liveteam', kind: 'add_webhook', input: JSON.stringify({ name: 'Deploys' }), title: 'Add a webhook', why: 'x', origin: JSON.stringify({ platform: 'api_server', chat_id: 'ag_liveteam' }) }).execute()
  const owner = await follower(KEY)
  const mia = await follower(MIA)
  emit({ name: 'ask.created', target: { type: 'ask', id: 'ask_liveowner', agentId: 'ag_liveteam' } })
  await until(() => owner.last('agents')?.agents[0]?.activity === 'waiting' && mia.last('agents') !== undefined)
  assert.equal(mia.last('agents')?.agents[0].activity, 'idle')
  const thread = async (headers: Record<string, string>) => (await app.inject({ method: 'GET', url: '/api/threads/ag_liveteam', headers })).json().waiting
  assert.deepEqual([await thread(KEY), await thread(MIA)], [true, false])
  await db.deleteFrom('ask').where('id', '=', 'ask_liveowner').execute()
  owner.ws.terminate()
  mia.ws.terminate()
})

function events(lines: { type: string }[], data: unknown) {
  const line = JSON.parse(String(data))
  if (line.object === 'event') lines.push(line)
}

async function follower(headers: Record<string, string>) {
  const heard: LiveDown[] = []
  const ws = await app.injectWS('/api/events', { headers }, { onInit: (socket) => socket.on('message', (data) => heard.push(JSON.parse(String(data)))) })
  await until(() => heard.length > 0)
  return {
    ws, heard,
    send: (message: unknown) => ws.send(JSON.stringify(message)),
    last: <T extends LiveDown['type']>(type: T) => heard.findLast((each): each is Extract<LiveDown, { type: T }> => each.type === type),
  }
}

async function until(done: () => boolean) {
  for (let i = 0; i < 300 && !done(); i++) await new Promise((wait) => setTimeout(wait, 10))
  assert.ok(done())
}

async function closed(ws: WebSocket) {
  const [code, reason] = await once(ws, 'close')
  return { code, reason: String(reason) }
}
