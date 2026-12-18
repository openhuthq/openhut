import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { SlackAdapter } from '@chat-adapter/slack'
import { Thread } from '@openhut/common/threads/thread.ts'
import { config } from '../../../src/server/platform/config.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { slackTyping } from '../../../src/plugins/chat/slack-bot.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { workFeed } from '../../../src/server/threads/work.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'
import { createHmac } from 'node:crypto'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { inbound, once } from '../../../src/plugins/channels/inbound.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { slack, slackSigned } from '../../../src/server/integrations/slack/slack.ts'
import { addPeople } from '../../server/people.ts'

const SIGNING = 'b'.repeat(32)

await migrate()
await addPeople({ id: 'usr_inbowner', email: 'inbound@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_inbslack', name: 'Wren', owner_id: 'usr_inbowner', instructions: '#', model: 'claude:sonnet', net: 91, channel_key: seal('k'.repeat(48)), awake: false }).execute()
await db.insertInto('channel').values({ id: 'ch_inbslack', agent_id: 'ag_inbslack', kind: 'slack', status: 'connected', account: null, owner_address: '', open: false, allowed: 'C0WREN0001', secrets: seal(JSON.stringify({ botToken: 'xoxb-wren', signingSecret: SIGNING })) }).execute()

const fake = await serveSlack()
test.after(() => fake.close())

const now = () => Math.floor(Date.now() / 1000)
const sign = (body: string, ts: number) => `v0=${createHmac('sha256', SIGNING).update(`v0:${ts}:${body}`).digest('hex')}`

function request(body: object, { ts = now(), signature, extra = {} }: { ts?: number; signature?: string; extra?: Record<string, string> } = {}) {
  const raw = JSON.stringify(body)
  return { agentId: 'ag_inbslack', body: Buffer.from(raw), headers: { 'x-slack-request-timestamp': String(ts), 'x-slack-signature': signature ?? sign(raw, ts), ...extra } }
}

const mention = (eventId: string) => ({ type: 'event_callback', event_id: eventId, event: { type: 'app_mention', user: 'U0SARA', text: '<@U0WREN> check the deploy', ts: '1765000000.000100', channel: 'C0WREN0001' } })

test('a Slack signature is accepted only for the exact body and within five minutes', () => {
  const ts = now()
  const signature = sign('{"a":1}', ts)
  assert.ok(slackSigned({ signingSecret: SIGNING, timestamp: String(ts), signature, body: '{"a":1}', receivedAt: ts }))
  assert.ok(!slackSigned({ signingSecret: SIGNING, timestamp: String(ts), signature, body: '{"a":2}', receivedAt: ts }))
  assert.ok(!slackSigned({ signingSecret: SIGNING, timestamp: String(ts), signature, body: '{"a":1}', receivedAt: ts + 301 }))
  assert.ok(!slackSigned({ signingSecret: 'c'.repeat(32), timestamp: String(ts), signature, body: '{"a":1}', receivedAt: ts }))
})

test('Slack\'s URL check is answered, and a request it didn\'t sign is refused', async () => {
  assert.deepEqual(await inbound.slack(request({ type: 'url_verification', challenge: 'abc123' })), { challenge: 'abc123' })
  await assert.rejects(inbound.slack(request(mention('Ev0BAD'), { signature: 'v0=' + '0'.repeat(64) })), (err: { status: number }) => err.status === 401)
  await assert.rejects(inbound.slack({ ...request(mention('Ev0NONE')), agentId: 'ag_nobody00' }), (err: { status: number }) => err.status === 404)
})

test('a mention becomes one message in its Slack thread, and a retry of the same event is dropped', async (t) => {
  fakeSlack(t)
  const received = t.mock.method(inbox, 'receive', async () => undefined)
  t.mock.method(slack, 'userName', async ({ userId }: { userId: string }) => (userId === 'U0SARA' ? 'Sara' : 'Wren'))
  t.mock.method(slack, 'user', async () => ({ name: 'Sara', email: 'inbound@example.com' }))
  assert.deepEqual(await inbound.slack(request(mention('Ev0ONE'))), {})
  assert.deepEqual(await inbound.slack(request(mention('Ev0ONE'))), { duplicate: true })
  assert.equal(received.mock.callCount(), 1)
  const [arg] = received.mock.calls[0].arguments as [{ where: unknown; said: { author: string; text: string; meta?: { asker?: string } }[] }]
  assert.equal(arg.said[0].meta?.asker, 'usr_inbowner', 'a Slack email that matches a person on the team')
  assert.deepEqual(arg.where, { platform: 'slack', chat_id: 'C0WREN0001', thread_id: '1765000000.000100', chat_name: '#deploys', url: 'https://example.slack.com/archives/C0WREN0001/p1765000000000001' })
  assert.deepEqual(arg.said.map(({ author, text }) => ({ author, text })), [{ author: 'Sara', text: '@Wren check the deploy' }])
  const elsewhere = mention('Ev0TWO')
  elsewhere.event.channel = 'C0NOTALLOW'
  await inbound.slack(request(elsewhere))
  assert.equal(received.mock.callCount(), 1)
})

test('a failed delivery can be retried: the event is only marked seen once it was handled', async () => {
  await assert.rejects(once('test:fail', async () => { throw new Error('boom') }), /boom/)
  assert.deepEqual(await once('test:fail', async () => undefined), {})
  assert.deepEqual(await once('test:fail', async () => undefined), { duplicate: true })
})

function fakeSlack(t: TestContext) {
  fake.calls.length = 0
  t.after(() => Object.assign(fake.state, { missingScope: false, replay: false, thread: [] }))
  return fake
}

async function serveSlack() {
  const url = 'https://example.slack.com/archives/C0WREN0001/p1765000000000001'
  const calls: string[][] = []
  const state = { missingScope: false, replay: false, thread: [] as object[] }
  const api = createServer(async (req, res) => {
    const method = req.url?.slice(1) ?? ''
    let body = ''
    for await (const chunk of req) body += chunk
    const params = new URLSearchParams(body)
    const get = (key: string) => params.get(key) ?? ''
    const respond = (data: object) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    if (method === 'upload') {
      calls.push([method])
      return res.writeHead(200).end('OK')
    }
    if (req.headers.authorization !== 'Bearer xoxb-wren') return respond({ ok: false, error: 'invalid_auth' })
    if (method === 'users.info') return respond({ ok: true, user: { name: get('user') === 'U0WREN' ? 'Wren' : 'Sara' } })
    if (method === 'conversations.info') return respond({ ok: true, channel: { id: 'C0WREN0001', name: 'deploys' } })
    if (method === 'auth.test') return respond({ ok: true, user_id: 'U0WREN', user: 'wren', bot_id: 'B0WREN' })
    if (method === 'conversations.replies') return respond({ ok: true, messages: state.thread })
    if (method === 'conversations.list') return respond({ ok: true, channels: [] })
    if (method === 'chat.getPermalink') return respond({ ok: true, permalink: url })
    if (method === 'files.getUploadURLExternal') {
      calls.push([method, get('filename')])
      return respond({ ok: true, file_id: 'F1', upload_url: `${config.slackApi}/upload` })
    }
    if (method === 'files.completeUploadExternal') {
      calls.push([method, get('channel_id'), get('thread_ts')])
      return respond({ ok: true, files: [{ id: 'F1' }] })
    }
    if (get('blocks')) {
      calls.push([method, get('thread_ts') || get('ts'), JSON.parse(get('blocks'))[1].elements[0].action_id])
      return respond({ ok: true, ts: '1765000000.000300' })
    }
    if (method === 'chat.postMessage') {
      calls.push([method, get('thread_ts'), get('markdown_text')])
      return respond({ ok: true, ts: '1765000000.000300' })
    }
    if (method === 'assistant.threads.setStatus') calls.push([method, get('channel_id'), get('thread_ts'), get('status')])
    if (method.startsWith('reactions.')) {
      calls.push([method, get('channel'), get('timestamp'), get('name')])
      if (state.replay) return respond({ ok: false, error: method === 'reactions.remove' ? 'no_reaction' : 'already_reacted' })
    }
    return respond(state.missingScope ? { ok: false, error: 'missing_scope' } : { ok: true })
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => api.once('listening', resolve))
  Object.assign(config, { slackApi: `http://127.0.0.1:${(api.address() as AddressInfo).port}` })
  return { calls, state, url, close: () => api.close() }
}

const root = '1765000000.000001'
const channel = 'C0WREN0001'
const place = { platform: 'slack', chat_id: channel, thread_id: root, chat_name: '' }

test('a Slack mention gets 👀, a live status, the reply and ✅, and its thread parses on the web', async (t) => {
  const { calls, state } = fakeSlack(t)
  const loop = fakeLoop(() => 'The deploy finished.')
  t.after(() => loop.mock.restore())
  const send = (ts: string) => inbound.slack(request({ ...mention(ts), event: { ...mention(ts).event, thread_ts: root, ts } }))
  await send('1765000000.000101')
  assert.deepEqual(calls, [
    ['reactions.add', channel, '1765000000.000101', 'eyes'],
    ['assistant.threads.setStatus', channel, root, 'Thinking…'],
    ['assistant.threads.setStatus', channel, root, ''],
    ['reactions.remove', channel, '1765000000.000101', 'eyes'],
    ['reactions.add', channel, '1765000000.000101', 'white_check_mark'],
    ['chat.postMessage', root, 'The deploy finished.'],
  ])
  const listed = await threadService.list({ actor: { id: 'usr_inbowner', email: 'inbound@example.com', role: 'owner' } })
  assert.deepEqual(Thread.parse(listed[0]) && listed[0].origin, { platform: 'slack', label: '#deploys' })
  state.missingScope = true
  await send('1765000002.000103')
  assert.deepEqual(calls.at(-1), ['chat.postMessage', root, 'The deploy finished.'], 'an app without reactions:write still answers')
})

test('a turn cut off by a restart still ends in ✅', async (t) => {
  const { calls } = fakeSlack(t)
  const loop = fakeLoop(() => 'Back.')
  t.after(() => loop.mock.restore())
  const threadId = await threadService.placeThread({ agentId: 'ag_inbslack', place: { ...place, thread_id: '1765000009.000001' } })
  const ref = '1765000009.000001'
  await threadService.add({ threadId, messages: [{ id: threadService.inboundId({ threadId, at: new Date(), ref }), role: 'user', parts: [{ type: 'text', text: 'hi' }], metadata: { ref, to: ['ag_inbslack'] } }] })
  await slackTyping({ threadId, agentId: 'ag_inbslack', place })
  await chat.flush(threadId)
  assert.deepEqual(calls.filter(([method]) => method.startsWith('reactions.')).map((each) => each.slice(2)), [[ref, 'eyes'], [ref, 'white_check_mark']])
})

test('the status names the running step and is sent again before Slack drops it', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const statuses: string[] = []
  t.mock.method(SlackAdapter.prototype, 'startTyping', async (_id: string, status: string) => { statuses.push(status) })
  const threadId = await threadService.placeThread({ agentId: 'ag_inbslack', place })
  const stop = await slackTyping({ threadId, agentId: 'ag_inbslack', place })
  const work = { calls: [{ id: '1', tool: 'Bash', kind: 'other' as const, app: null, label: 'Run the tests', past: 'Ran the tests', status: 'running' as const, ms: 0 }], ms: 0 }
  workFeed.show({ threadId, agentId: 'ag_inbslack', work })
  workFeed.show({ threadId, agentId: 'ag_inbslack', work: { ...work, ms: 9 } })
  t.mock.timers.tick(180_000)
  await stop()
  assert.deepEqual(statuses, ['Thinking…', 'Run the tests…', 'Run the tests…', 'Run the tests…', 'Run the tests…', ''])
})

test('tagged into a thread that was already going, the agent reads what was said before, once', async (t) => {
  const { state } = fakeSlack(t)
  const heard: string[] = []
  const loop = fakeLoop(({ text }) => { heard.push(text); return 'Read it.' })
  t.after(() => loop.mock.restore())
  const base = now() - 60
  const at = (n: number) => `${base + n}.000001`
  const start = at(0)
  const say = (n: number, user: string, text: string, extra = {}) => ({ type: 'message', user, text, ts: at(n), thread_ts: start, ...extra })
  const tag = (n: number, text: string) => inbound.slack(request({ ...mention(`EvH${n}`), event: { ...mention('').event, thread_ts: start, ts: at(n), text } }))
  state.thread = [say(0, 'U0YAC', 'Deploy 412 broke login'), say(1, 'U0WREN', 'Posted by the agent itself', { bot_id: 'B0WREN' }), say(2, 'U0SARA', '<@U0WREN> can you read that?')]
  await tag(2, '<@U0WREN> can you read that?')
  assert.match(heard[0], /Deploy 412 broke login[\s\S]*Posted by the agent itself[\s\S]*Now:[\s\S]*can you read that\?/)
  state.thread = [...state.thread, say(3, 'U0WREN', 'Read it.', { bot_id: 'B0WREN' }), say(64, 'U0YAC', 'Rolled back now'), say(65, 'U0SARA', '<@U0WREN> and now?')]
  await tag(65, '<@U0WREN> and now?')
  assert.match(heard[1], /Rolled back now[\s\S]*and now\?/)
  const threadId = await threadService.placed({ ...place, thread_id: start })
  const texts = (await threadService.messages(threadId!)).map(({ message }) => message.parts.map((part) => part.text ?? '').join(''))
  assert.deepEqual(texts.sort(), ['@Wren and now?', '@Wren can you read that?', 'Deploy 412 broke login', 'Posted by the agent itself', 'Read it.', 'Read it.', 'Rolled back now'], 'each message is saved once')
})
