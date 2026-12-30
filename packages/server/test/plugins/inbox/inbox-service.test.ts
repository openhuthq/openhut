import { botTools } from '../../helpers/bot-tools.ts'
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { asks } from '../../../src/core/asks.ts'
import { inboxReceiver } from '../../../src/plugins/inbox/inbox-controller.ts'
import { deliveryIdOf, iconOf, inboxService, withSeen } from '../../../src/plugins/inbox/inbox-service.ts'
import { routineService } from '../../../src/plugins/inbox/routines.ts'
import { channelService } from '../../../src/plugins/channels/channel-service.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { botService } from '../../../src/server/bots/bot-service.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
import { appWakes } from '../chat/app-wakes.ts'
import { addPeople } from '../../server/people.ts'

fakeAgentd()
await migrate()
await addPeople({ id: 'usr_hookownr', email: 'hook@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_hookpuls', name: 'Pulse', owner_id: 'usr_hookownr', instructions: '#', model: 'claude:sonnet', net: 91, channel_key: seal('k'.repeat(48)), awake: false }).execute()
await db.insertInto('channel').values({ id: 'ch_hookslak', agent_id: 'ag_hookpuls', kind: 'slack', status: 'connected', account: null, owner_address: '', open: false, allowed: 'C0ALERTS', secrets: '' }).execute()
signIn({ email: 'hook@example.com' })
await refresh()
const owner = { id: 'usr_hookownr', email: 'hook@example.com', role: 'owner' as const }
const { told, settled } = appWakes()

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(inboxReceiver, { prefix: '/inbox' })

const alert = (id: string) => JSON.stringify({ specversion: '1.0', id, type: 'observability.alert.triggered', data: { alert_rule_name: 'Postgres CPU', state: 'firing', resource_name: 'pulse-db', value: 93 } })
const doSigned = ({ secret, body, at = Math.floor(Date.now() / 1000) }: { secret: string; body: string; at?: number }) =>
  `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${body}`).digest('hex')}`
const post = ({ id, body, headers }: { id: string; body: string | Buffer; headers: Record<string, string> }) =>
  app.inject({ method: 'POST', url: `/inbox/${id}`, payload: body, headers: { 'content-type': 'application/cloudevents+json', ...headers } })
const settle = settled

test('a DigitalOcean alert with a valid signature reaches the bot\'s chat as a message with the raw payload', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'DO Postgres alerts' })
  assert.match(hook.url, /\/inbox\/wh_[a-z0-9]{8}$/)
  const body = alert('evt-1')
  const res = await post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook.secret, body }) } })
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().repeat, false)
  await settle()
  assert.equal(told.length, 1)
  assert.match(told[0].text, /^Webhook wh_[a-z0-9]+ "DO Postgres alerts" was just called\./)
  assert.ok(told[0].text.endsWith(body))
  assert.ok((await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' }))[0].lastAt)
})

test('a bad or stale signature is refused with 401 and nothing is delivered', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Bad' })
  const body = alert('evt-bad')
  const before = told.length
  assert.equal((await post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: 'whsec_wrong', body }) } })).statusCode, 401)
  assert.equal((await post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook.secret, body, at: Math.floor(Date.now() / 1000) - 600 }) } })).statusCode, 401)
  assert.equal((await post({ id: hook.id, body, headers: {} })).statusCode, 401)
  assert.equal((await post({ id: hook.id, body, headers: { authorization: 'Bearer nope' } })).statusCode, 401)
  assert.equal((await post({ id: 'wh_nothere1', body, headers: {} })).statusCode, 404)
  await settle()
  assert.equal(told.length, before)
  const seen = async () => (await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).find((each) => each.id === hook.id)
  assert.ok((await seen())?.refusedAt)
  assert.equal((await post({ id: hook.id, body, headers: { authorization: `Bearer ${hook.secret}` } })).statusCode, 200)
  assert.equal((await seen())?.refusedAt, null)
  await settle()
})

test('the generic HMAC header and a bearer secret are accepted too', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Generic' })
  const body = '{"hello":"hmac"}'
  const hub = `sha256=${createHmac('sha256', hook.secret).update(body).digest('hex')}`
  assert.equal((await post({ id: hook.id, body, headers: { 'x-hub-signature-256': hub } })).statusCode, 200)
  assert.equal((await post({ id: hook.id, body: '{"hello":"bearer"}', headers: { authorization: `Bearer ${hook.secret}` } })).statusCode, 200)
})

test('the secret in the address is accepted, a wrong or missing one gets 401, and it never reaches the bot', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'URL only' })
  const body = '{"hello":"query"}'
  const before = told.length
  assert.equal((await post({ id: `${hook.id}?secret=whsec_wrong`, body, headers: {} })).statusCode, 401)
  assert.equal((await post({ id: hook.id, body, headers: {} })).statusCode, 401)
  const res = await post({ id: `${hook.id}?secret=${encodeURIComponent(hook.secret)}`, body, headers: {} })
  assert.equal(res.statusCode, 200)
  assert.ok(res.json().id)
  await settle()
  assert.equal(told.length, before + 1)
  const delivery = await db.selectFrom('delivery').selectAll().where('webhook_id', '=', hook.id).executeTakeFirstOrThrow()
  assert.equal(delivery.text, body)
  assert.ok(!JSON.stringify(told.slice(before)).includes(hook.secret))
})

test('a repeat of the same delivery is dropped', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Repeats' })
  const body = alert('evt-repeat')
  const first = await post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook.secret, body }) } })
  const again = await post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook.secret, body, at: Math.floor(Date.now() / 1000) + 1 }) } })
  assert.equal(first.json().repeat, false)
  assert.equal(again.statusCode, 200)
  assert.deepEqual(again.json(), { object: 'delivery', id: null, repeat: true })
  assert.equal((await db.selectFrom('delivery').select('id').where('webhook_id', '=', hook.id).execute()).length, 1)
})

test('a body over 256 KB is refused with 413', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Big' })
  const body = Buffer.alloc(256 * 1024 + 1, 'a')
  const res = await post({ id: hook.id, body, headers: { authorization: `Bearer ${hook.secret}` } })
  assert.equal(res.statusCode, 413)
})

test('a rotated secret stops the old one, and a deleted hook is gone', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Rotate' })
  const rotated = await inboxService.rotateSecret({ actor: owner, id: hook.id })
  assert.notEqual(rotated.secret, hook.secret)
  assert.equal((await post({ id: hook.id, body: '{"a":1}', headers: { authorization: `Bearer ${hook.secret}` } })).statusCode, 401)
  assert.equal((await post({ id: hook.id, body: '{"a":1}', headers: { authorization: `Bearer ${rotated.secret}` } })).statusCode, 200)
  await inboxService.remove({ actor: owner, id: hook.id })
  assert.equal((await post({ id: hook.id, body: '{"a":2}', headers: { authorization: `Bearer ${rotated.secret}` } })).statusCode, 404)
})

test('webhook with a name waits for approval; approving creates the webhook and tells the bot its address, and its calls run on the server', async () => {
  const client = await botTools('ag_hookpuls')
  const described = JSON.parse(((await client.callTool({ name: 'describe_tool', arguments: { names: ['webhook'] } })).content as { text: string }[])[0]!.text) as { name: string; schema: { properties: Record<string, { enum?: string[] }> } }[]
  const listed = new Map(described.map((each) => [each.name, each.schema]))
  assert.deepEqual(Object.keys(listed.get('webhook')?.properties ?? {}).sort(), ['card', 'description', 'filter', 'fingerprint', 'id', 'name', 'setup', 'thread', 'threads'])
  assert.deepEqual(listed.get('webhook')?.properties.threads?.enum, ['group', 'each'])
  const slack = { platform: 'slack', chat_id: 'C0ALERTS', chat_type: 'group', chat_name: 'db-alerts' }
  const asked = await client.callTool({ name: 'webhook', arguments: { description: 'React to Postgres alerts.', name: 'DO Postgres alerts', threads: 'each', origin: slack } })
  const text = (asked.content as { text: string }[])[0].text
  assert.match(text, /^Asked for approval \(ask_[a-z0-9]+\): Add a webhook named DO Postgres alerts\./)
  const id = /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''
  const known = new Set((await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).map((each) => each.id))
  const approved = await asks.approve({ actor: owner, id })
  assert.equal(approved.status, 'done')
  const hook = (await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).find((each) => !known.has(each.id))
  assert.equal(hook?.threads, 'each')
  const hookId = hook?.id ?? ''

  const decision = told.find((each) => /Its address is/.test(each.text))
  assert.match(decision?.text ?? '', new RegExp(`Its address is \\S+/inbox/${hookId}\\.`))
  assert.doesNotMatch(decision?.text ?? '', new RegExp(hook?.secret ?? 'none'))

  const body = alert('evt-slack')
  assert.equal((await post({ id: hookId, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook?.secret ?? '', body }) } })).statusCode, 200)
  const self = JSON.parse(((await client.callTool({ name: 'self', arguments: {} })).content as { text: string }[])[0].text)
  assert.ok(self.webhooks.some((each: { url: string }) => each.url.endsWith(hookId)))
})

test('a routine set up in Slack runs in Main and can run with no end date', async () => {
  const slack = { platform: 'slack', chat_id: 'C0ALERTS', chat_type: 'group', chat_name: 'db-alerts' }
  const reply = await routineService.schedule({ botId: 'ag_hookpuls', input: { name: 'Check slow queries', plan: 'Look at pg_stat_statements.', cron: '0 9 * * *', origin: slack } })
  assert.match(reply, /reports in your chat/)
  const id = /rt_[a-z0-9]+/.exec(reply)?.[0] ?? ''
  const row = await db.selectFrom('routine').select('origin').where('id', '=', id).executeTakeFirstOrThrow()
  const origin = JSON.parse(row.origin) as { platform: string; chat_id: string }
  assert.equal(origin.platform, 'api_server')
  assert.equal(origin.chat_id, 'ag_hookpuls')
  const before = (await routineService.list({ actor: owner, botId: 'ag_hookpuls' })).find((each) => each.id === id)
  assert.ok(before?.until)
  assert.equal((await routineService.update({ actor: owner, id, until: null })).until, null)
})

test('the owner sees the last payload a webhook got', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Last call' })
  assert.equal(hook.lastPayload, null)
  await post({ id: hook.id, body: '{"n":1}', headers: { authorization: `Bearer ${hook.secret}` } })
  await post({ id: hook.id, body: '{"n":2}', headers: { authorization: `Bearer ${hook.secret}` } })
  const listed = (await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).find((each) => each.id === hook.id)
  assert.equal(listed?.lastPayload, '{"n":2}')
})

test('a member who can chat with a whole-team bot can\'t touch its webhooks or routines, or approve add_webhook', async () => {
  await addPeople({ id: 'usr_hookmmbr', email: 'member@example.com', role: 'member', removed_at: null })
  const member = { id: 'usr_hookmmbr', email: 'member@example.com', role: 'member' as const }
  await botService.update({ actor: owner, id: 'ag_hookpuls', patch: { shared: true } })
  assert.equal((await botService.requireUse({ actor: member, id: 'ag_hookpuls' })).id, 'ag_hookpuls')
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Owner only' })
  const routine = /rt_[a-z0-9]+/.exec(await routineService.schedule({ botId: 'ag_hookpuls', input: { name: 'Nightly', plan: 'x', cron: '0 3 * * *', origin: { platform: 'slack', chat_id: 'C0ALERTS', chat_type: 'group', chat_name: 'db-alerts' } } }))?.[0] ?? ''
  await db.insertInto('ask').values({ id: 'chg_hookmmbr', agent_id: 'ag_hookpuls', kind: 'add_webhook', input: JSON.stringify({ name: 'Sneaky' }), title: 'Add a webhook named Sneaky', why: 'x', origin: JSON.stringify({ platform: 'slack', chat_id: 'C0ALERTS' }), expires_at: new Date(Date.now() + 60_000) }).execute()
  for (const attempt of [
    inboxService.webhooks({ actor: member, botId: 'ag_hookpuls' }),
    inboxService.createSource({ actor: member, agentId: 'ag_hookpuls', name: 'Mine' }),
    inboxService.updateWebhook({ actor: member, id: hook.id, name: 'Renamed' }),
    inboxService.rotateSecret({ actor: member, id: hook.id }),
    inboxService.remove({ actor: member, id: hook.id }),
    routineService.update({ actor: member, id: routine, until: null }),
    routineService.stop({ actor: member, id: routine }),
    asks.approve({ actor: member, id: 'chg_hookmmbr' }),
  ]) await assert.rejects(attempt, { status: 403 })
  assert.equal((await db.selectFrom('webhook').select('id').where('name', 'in', ['Mine', 'Sneaky', 'Renamed']).execute()).length, 0)
  assert.equal((await asks.approve({ actor: owner, id: 'chg_hookmmbr' })).status, 'done')
})

const doAlert = ({ id, state, value, time }: { id: string; state: string; value: number; time: string }) => JSON.stringify({ id, subject: 'pulse-db', time, data: { alert_rule_name: 'CPU high', resource_name: 'pulse-db', state, value } })
const doPost = ({ hook, body, headers = {} }: { hook: { id: string; secret: string }; body: string; headers?: Record<string, string> }) =>
  post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook.secret, body }), ...headers } })

test('the delivery id comes from the sender\'s header, else the payload\'s top-level id', () => {
  assert.equal(deliveryIdOf({ headers: { 'x-github-delivery': 'g1' }, payload: { id: 'p1' } }), 'g1')
  assert.equal(deliveryIdOf({ headers: { 'idempotency-key': 'k1' }, payload: {} }), 'k1')
  assert.equal(deliveryIdOf({ headers: { 'webhook-id': 'w1' }, payload: {} }), 'w1')
  assert.equal(deliveryIdOf({ headers: {}, payload: { id: 'p1' } }), 'p1')
  assert.equal(deliveryIdOf({ headers: {}, payload: { id: 7 } }), undefined)
})

const DO_THREAD = 'p => `${p.subject}/${p.data.alert_rule_name}`'
const DO_CARD = 'p => ({ title: `${p.data.alert_rule_name} · ${p.data.resource_name}`, status: p.data.state, details: `${p.data.value}%`, link: "https://cloud.digitalocean.com/monitoring", icon: "digitalocean" })'

test('in group mode an alert and its recovery share a thread; a resend is counted, not woken; each call\'s message carries its card', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'DO alerts' })
  assert.equal(hook.threads, 'group')
  const first = told.length
  assert.equal((await doPost({ hook, body: doAlert({ id: 'g-1', state: 'STATE_TRIGGERED', value: 93.4, time: '2026-11-26T10:00:00Z' }) })).json().repeat, false)
  await settle()
  assert.match(told[first].text, /First call webhook with id wh_/)
  const saved = await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, thread: DO_THREAD, card: DO_CARD, filter: 'p => p.data.value > 50', fingerprint: 'p => p.id' })
  assert.match(saved, /- filter: keep\n- fingerprint: "g-1"\n- thread: "pulse-db\/CPU high"\n- card: \{"title":"CPU high · pulse-db","status":"STATE_TRIGGERED","details":"93.4%","link":"https:\/\/cloud.digitalocean.com\/monitoring","icon":"found"\}/)
  const icon = await iconOf('digitalocean')
  assert.equal(icon?.hex, '0080FF')
  assert.deepEqual((await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).find((each) => each.id === hook.id)?.preview, { title: 'CPU high · pulse-db', status: 'STATE_TRIGGERED', details: '93.4%', link: 'https://cloud.digitalocean.com/monitoring', icon })
  assert.equal((await doPost({ hook, body: doAlert({ id: 'g-2', state: 'STATE_TRIGGERED', value: 95, time: '2026-11-26T10:05:00Z' }) })).json().repeat, false)
  await settle()
  assert.equal((await doPost({ hook, body: doAlert({ id: 'g-3', state: 'STATE_RECOVERED', value: 40.25, time: '2026-11-26T10:20:00Z' }) })).json().skipped, true)
  assert.equal((await doPost({ hook, body: doAlert({ id: 'g-2', state: 'STATE_TRIGGERED', value: 96, time: '2026-11-26T10:06:00Z' }) })).json().repeat, true)
  await settle()
  const [, triggered] = told.slice(first)
  assert.equal(told.length - first, 2)
  assert.doesNotMatch(triggered.text, /First call webhook/)
  assert.equal(told[first].threadId, triggered.threadId)
  assert.deepEqual({ author: triggered.metadata?.author, call: triggered.metadata?.call }, { author: 'DO alerts', call: { webhookId: hook.id, card: { title: 'CPU high · pulse-db', status: 'STATE_TRIGGERED', details: '95%', link: 'https://cloud.digitalocean.com/monitoring', icon } } })
  const item = await db.selectFrom('delivery').select(['seen', 'sample', 'thread_id']).where('webhook_id', '=', hook.id).where('text', 'like', '%g-2%').executeTakeFirstOrThrow()
  assert.equal(item.seen, 2)
  assert.match(item.sample ?? '', /"value":96/)
  assert.equal(item.thread_id, triggered.threadId)
  const listed = (await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).find((each) => each.id === hook.id)
  assert.equal(listed?.skipped, 1)
  assert.equal(listed?.filter, 'p => p.data.value > 50')
  assert.match(listed?.lastPayload ?? '', /"value":96/)
})

test('a filter that throws or times out drops the call, and an empty string clears a function', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Strict' })
  await doPost({ hook, body: '{"n":1}' })
  await settle()
  assert.match(await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, filter: 'p => p.nope.deeper' }), /- filter: error: .*cannot read propert(y|ies) .*of undefined/i)
  assert.equal((await doPost({ hook, body: '{"n":2}' })).json().skipped, true)
  await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, filter: 'p => { for (;;) {} }' })
  assert.equal((await doPost({ hook, body: '{"n":3}' })).json().skipped, true)
  assert.match(await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, filter: '' }), /- filter: keep \(no filter\)/)
  assert.equal((await doPost({ hook, body: '{"n":4}' })).json().repeat, false)
  await settle()
  assert.equal((await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).find((each) => each.id === hook.id)?.skipped, 0)
})

test('a repeat of a call already told counts on its message, in the batch row and on the card', () => {
  const metadata = { author: 'CI', call: { webhookId: 'wh_x', card: { title: 'Run' }, calls: [{ status: 'failure', at: '2026-11-26T10:00:00.000Z' }, { status: 'success', at: '2026-11-26T10:01:00.000Z' }] } }
  assert.deepEqual(withSeen({ metadata, at: '2026-11-26T10:00:00.000Z', seen: 2 }).call, { ...metadata.call, calls: [{ status: 'failure', at: '2026-11-26T10:00:00.000Z', seen: 2 }, metadata.call.calls[1]] })
  assert.deepEqual(withSeen({ metadata, at: '2026-11-26T10:01:00.000Z', seen: 3 }).call, { ...metadata.call, calls: [metadata.call.calls[0], { status: 'success', at: '2026-11-26T10:01:00.000Z', seen: 3 }], seen: 3 })
  assert.deepEqual(withSeen({ metadata: { call: { webhookId: 'wh_x' } }, at: 'x', seen: 2 }).call, { webhookId: 'wh_x', seen: 2 })
})

test('a crash after a call is claimed but before its message is saved heals on the sender\'s retry: one message, counted twice', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Crashy' })
  const body = alert('evt-crash')
  const source = await db.selectFrom('webhook').selectAll().where('id', '=', hook.id).executeTakeFirstOrThrow()
  const fingerprint = (await import('../../../src/server/platform/secrets.ts')).sha('evt-crash')
  await db.insertInto('delivery').values({ id: 'hd_crashed1', webhook_id: source.id, agent_id: source.agent_id, fingerprint, text: body, created_at: new Date() }).execute()
  const before = told.length
  const res = await post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook.secret, body }) } })
  assert.equal(res.json().repeat, true)
  assert.equal(told.length, before + 1, 'the lost message is delivered on the retry')
  await post({ id: hook.id, body, headers: { 'x-digitalocean-signature': doSigned({ secret: hook.secret, body }) } })
  assert.equal(told.length, before + 1, 'and only once')
  const item = await db.selectFrom('delivery').select(['seen', 'thread_id', 'message_id']).where('id', '=', 'hd_crashed1').executeTakeFirstOrThrow()
  assert.equal(item.seen, 3)
  assert.ok(item.thread_id && item.message_id)
})

test('renaming a webhook tells every open screen', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Old name' })
  const heard: unknown[] = []
  listen(({ name, target }) => { if (name === 'inbox.source_updated') heard.push(target) })
  assert.equal((await inboxService.updateWebhook({ actor: owner, id: hook.id, name: ' Stripe ' })).name, 'Stripe')
  assert.deepEqual(heard, [{ type: 'webhook', id: hook.id, agentId: 'ag_hookpuls' }])
})

test('X-Group-Key picks the thread even in each mode, where a call without it starts a new thread', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Keys' })
  const first = told.length
  await Promise.all([1, 2].map(n => doPost({ hook, body: JSON.stringify({ n }), headers: { 'x-group-key': 'order-9' } })))
  await settle()
  assert.equal(told[first].threadId, told[first + 1].threadId)
  assert.match(await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, threads: 'each' }), /Each call starts a new thread/)
  assert.equal((await inboxService.webhooks({ actor: owner, botId: 'ag_hookpuls' })).find((each) => each.id === hook.id)?.threads, 'each')
  assert.equal((await inboxService.updateWebhook({ actor: owner, id: hook.id, threads: 'each' })).threads, 'each')
  await doPost({ hook, body: '{"n":3}' })
  await doPost({ hook, body: '{"n":4}' })
  await settle()
  await doPost({ hook, body: '{"n":5}', headers: { 'x-group-key': 'order-9' } })
  await settle()
  await doPost({ hook, body: '{"n":6}', headers: { 'x-group-key': 'order-9' } })
  await settle()
  assert.equal(told.length - first, 6)
  assert.notEqual(told[first + 2].threadId, told[first + 3].threadId)
  assert.notEqual(told[first + 2].threadId, told[first].threadId)
  assert.equal(told[first + 4].threadId, told[first].threadId)
  assert.equal(told[first + 5].threadId, told[first].threadId)
})

test('X-Fingerprint decides which calls are the same event, over the bot\'s fingerprint function and the delivery id', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'ClickHouse alerts' })
  await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, fingerprint: 'p => p.n' })
  assert.equal((await doPost({ hook, body: '{"n":1}', headers: { 'x-fingerprint': 'slow-queries', 'idempotency-key': 'k1' } })).json().repeat, false)
  assert.equal((await doPost({ hook, body: '{"n":2}', headers: { 'x-fingerprint': 'slow-queries', 'idempotency-key': 'k2' } })).json().repeat, true)
  assert.equal((await doPost({ hook, body: '{"n":2}', headers: { 'x-fingerprint': 'disk-full' } })).json().repeat, false)
  assert.equal((await doPost({ hook, body: '{"n":2}' })).json().repeat, false)
  assert.equal((await doPost({ hook, body: '{"n":3}' })).json().repeat, false)
  assert.equal((await doPost({ hook, body: '{"n":3,"again":true}' })).json().repeat, true)
  await settle()
})

test('a top-level "x-group-key" in a JSON body picks the thread like the header, even in each mode, and the header wins', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'HyperDX', threads: 'each' })
  const first = told.length
  await doPost({ hook, body: '{"x-group-key":"svc-api","n":1}' })
  await settle()
  await doPost({ hook, body: '{"x-group-key":"svc-api","n":2}' })
  await settle()
  await doPost({ hook, body: '{"x-group-key":"svc-api","n":3}', headers: { 'x-group-key': 'svc-web' } })
  await settle()
  await doPost({ hook, body: '{"x-group-key":7,"n":4}' })
  await settle()
  assert.equal(told.length - first, 4)
  assert.equal(told[first].threadId, told[first + 1].threadId)
  assert.notEqual(told[first + 2].threadId, told[first].threadId)
  assert.notEqual(told[first + 3].threadId, told[first].threadId)
})

test('a top-level "x-fingerprint" in a JSON body names the event over the bot\'s function, and the header wins', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'HyperDX alerts' })
  await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, fingerprint: 'p => p.n' })
  assert.equal((await doPost({ hook, body: '{"x-fingerprint":"error-rate","n":1}' })).json().repeat, false)
  assert.equal((await doPost({ hook, body: '{"x-fingerprint":"error-rate","n":2}' })).json().repeat, true)
  assert.equal((await doPost({ hook, body: '{"x-fingerprint":"error-rate","n":3}', headers: { 'x-fingerprint': 'latency' } })).json().repeat, false)
  assert.equal((await doPost({ hook, body: '{"x-fingerprint":["x"],"n":4}' })).json().repeat, false)
  assert.equal((await doPost({ hook, body: '{"x-fingerprint":["y"],"n":4}' })).json().repeat, true)
  await settle()
})

test('changing thread mid-conversation keeps each thread: its last call\'s new key maps to it, other groups still get their own', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Regrouped' })
  const first = told.length
  await doPost({ hook, body: doAlert({ id: 'r-1', state: 'STATE_TRIGGERED', value: 91, time: '2026-11-26T13:00:00Z' }) })
  await settle()
  const threadId = told[first].threadId
  await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, thread: DO_THREAD })
  await doPost({ hook, body: doAlert({ id: 'r-2', state: 'STATE_RECOVERED', value: 30, time: '2026-11-26T13:20:00Z' }) })
  await settle()
  assert.equal(told[first + 1].threadId, threadId)
  await doPost({ hook, body: JSON.stringify({ id: 'r-3', subject: 'other-db', data: { alert_rule_name: 'CPU high' } }) })
  await settle()
  assert.notEqual(told[first + 2].threadId, threadId)
})

test('a webhook\'s calls and answers stay in the app: no Discord thread per call, nothing posted', async () => {
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: '9' }))
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'DO alerts' })
  await inboxService.setThreads({ botId: 'ag_hookpuls', id: hook.id, thread: DO_THREAD, card: DO_CARD })
  const first = told.length
  await doPost({ hook, body: doAlert({ id: 'a-1', state: 'STATE_TRIGGERED', value: 91, time: '2026-11-26T11:00:00Z' }) })
  await settle()
  const threadId = told[first].threadId ?? ''
  const thread = await threadService.get({ id: threadId })
  assert.equal(thread.readOnly, false)
  assert.equal(thread.place, null)
  await threadService.post({ threadId, text: 'CPU is high.' })
  await chat.flush(threadId)
  assert.equal(sent.mock.callCount(), 0)
  sent.mock.restore()
})

test('the chat says which webhook called and what happened, before the bot has made a card', async () => {
  const hook = await inboxService.createSource({ actor: owner, agentId: 'ag_hookpuls', name: 'Stripe payouts' })
  await doPost({ hook, body: JSON.stringify({ id: 'evt_1', object: 'event', type: 'payout.failed', data: { object: { amount: 4900, currency: 'usd' } } }) })
  await settle()
  const said = await threadService.messages('ag_hookpuls')
  const root = said.map((each) => each.message).findLast((each) => each.role === 'user')
  assert.deepEqual(root && { parts: root.parts, via: (root.metadata as { via?: string }).via }, { parts: [{ type: 'text', text: 'Payout failed · $49.00' }], via: 'Webhook · Stripe payouts' })
})
