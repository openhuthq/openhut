import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { inbound, once, relayedAt } from '../../../src/server/channels/inbound.ts'
import { inbox } from '../../../src/server/inbox/inbox.ts'
import { slack, slackSigned } from '../../../src/server/integrations/slack/slack.ts'

const SIGNING = 'b'.repeat(32)
const PROXY = 'proxy-secret'

await migrate()
await db.insertInto('person').values({ id: 'usr_inbowner', email: 'inbound@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values({ id: 'ag_inbslack', name: 'Wren', owner_id: 'usr_inbowner', instructions: '#', model: 'claude:sonnet', net: 91, channel_key: seal('k'.repeat(48)), awake: false }).execute()
await db.insertInto('channel').values({ id: 'ch_inbslack', agent_id: 'ag_inbslack', kind: 'slack', status: 'connected', account: null, owner_address: '', open: false, allowed: 'C0WREN0001', secrets: seal(JSON.stringify({ botToken: 'xoxb-wren', signingSecret: SIGNING })) }).execute()

const now = () => Math.floor(Date.now() / 1000)
const sign = (body: string, ts: number) => `v0=${createHmac('sha256', SIGNING).update(`v0:${ts}:${body}`).digest('hex')}`
const relay = (signature: string, t: number) => `t=${t},v1=${createHmac('sha256', PROXY).update(`${t}:${signature}`).digest('hex')}`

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

test('the proxy header gives the time it received the request only when the proxy signed it with this signature', () => {
  assert.equal(relayedAt({ header: relay('v0=abc', 1765000000), signature: 'v0=abc', secret: PROXY }), 1765000000)
  assert.equal(relayedAt({ header: relay('v0=abc', 1765000000), signature: 'v0=xyz', secret: PROXY }), undefined)
  assert.equal(relayedAt({ header: relay('v0=abc', 1765000000), signature: 'v0=abc', secret: 'other' }), undefined)
  assert.equal(relayedAt({ header: relay('v0=abc', 1765000000), signature: 'v0=abc', secret: '' }), undefined)
  assert.equal(relayedAt({ header: 'garbage', signature: 'v0=abc', secret: PROXY }), undefined)
})

test('Slack\'s URL check is answered, and a request it didn\'t sign is refused', async () => {
  assert.deepEqual(await inbound.slack(request({ type: 'url_verification', challenge: 'abc123' })), { challenge: 'abc123' })
  await assert.rejects(inbound.slack(request(mention('Ev0BAD'), { signature: 'v0=' + '0'.repeat(64) })), (err: { status: number }) => err.status === 401)
  await assert.rejects(inbound.slack({ ...request(mention('Ev0NONE')), agentId: 'ag_nobody00' }), (err: { status: number }) => err.status === 404)
})

test('a mention becomes one message in its Slack thread, and a retry of the same event is dropped', async (t) => {
  const received = t.mock.method(inbox, 'receive', async () => undefined)
  t.mock.method(slack, 'userName', async ({ userId }: { userId: string }) => (userId === 'U0SARA' ? 'Sara' : 'Wren'))
  t.mock.method(slack, 'user', async () => ({ name: 'Sara', email: 'inbound@example.com' }))
  assert.deepEqual(await inbound.slack(request(mention('Ev0ONE'))), {})
  assert.deepEqual(await inbound.slack(request(mention('Ev0ONE'))), { duplicate: true })
  assert.equal(received.mock.callCount(), 1)
  const [arg] = received.mock.calls[0].arguments as [{ where: unknown; said: { author: string; text: string; meta?: { asker?: string } }[] }]
  assert.equal(arg.said[0].meta?.asker, 'usr_inbowner', 'a Slack email that matches a person on the team')
  assert.deepEqual(arg.where, { platform: 'slack', chat_id: 'C0WREN0001', thread_id: '1765000000.000100', chat_name: '' })
  assert.deepEqual(arg.said.map(({ author, text }) => ({ author, text })), [{ author: 'Sara', text: '@Wren check the deploy' }])
  const elsewhere = mention('Ev0TWO')
  elsewhere.event.channel = 'C0NOTALLOW'
  await inbound.slack(request(elsewhere))
  assert.equal(received.mock.callCount(), 1)
})

test('an old Slack request is accepted only with a valid proxy header saying when it arrived', async (t) => {
  const received = t.mock.method(inbox, 'receive', async () => undefined)
  t.mock.method(slack, 'userName', async () => 'Sara')
  t.mock.method(slack, 'user', async () => ({ name: 'Sara' }))
  process.env.OPENHUT_PROXY_SECRET = PROXY
  t.after(() => { delete process.env.OPENHUT_PROXY_SECRET })
  const ts = now() - 3600
  const raw = JSON.stringify(mention('Ev0LATE'))
  const signature = sign(raw, ts)
  await assert.rejects(inbound.slack(request(mention('Ev0LATE'), { ts })), (err: { status: number }) => err.status === 401)
  await assert.rejects(inbound.slack(request(mention('Ev0LATE'), { ts, extra: { 'x-openhut-received-at': relay('v0=forged', ts + 2) } })), (err: { status: number }) => err.status === 401)
  await inbound.slack(request(mention('Ev0LATE'), { ts, extra: { 'x-openhut-received-at': relay(signature, ts + 2) } }))
  assert.equal(received.mock.callCount(), 1)
})

test('a failed delivery can be retried: the event is only marked seen once it was handled', async () => {
  await assert.rejects(once('test:fail', async () => { throw new Error('boom') }), /boom/)
  assert.deepEqual(await once('test:fail', async () => undefined), {})
  assert.deepEqual(await once('test:fail', async () => undefined), { duplicate: true })
})
