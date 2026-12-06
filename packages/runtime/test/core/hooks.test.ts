import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { manifest } from '../../src/harnesses/hermes/events.ts'
import { runSlackAction } from '../../src/core/hooks.ts'
import { gatewayServer } from '../../src/server/gateway/gateway-server.ts'
import { activity } from '../../src/server/gateway/activity.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { agentToken, seal } from '../../src/server/platform/secrets.ts'

await migrate()
await db.insertInto('person').values({ id: 'usr_hookownr', email: 'hooks@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values({ id: 'ag_hookagnt', name: 'Hooks', owner_id: 'usr_hookownr', instructions: '#', model: 'claude:sonnet', net: 91, channel_key: seal('k'.repeat(48)) }).execute()
const server = gatewayServer.create().listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
const call = (path: string, body: unknown) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method: 'POST', headers: { authorization: `Agent ${agentToken({ id: 'ag_hookagnt', epoch: 0 })}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const CARD = '```spec\n{"op":"add","path":"/root","value":"c"}\n{"op":"add","path":"/elements/c","value":{"type":"Card","props":{"title":"Deploy #142"}}}\n```'
test.after(() => server.close())

test('the manifest lists every local tool with its JSON schema, and which hooks the plugins use', () => {
  const { tools, hooks } = manifest()
  assert.deepEqual(tools.map((tool) => tool.name), ['post_message'])
  assert.equal(tools[0].parameters.type, 'object')
  assert.deepEqual(tools[0].parameters.required, ['message'])
  assert.equal('$schema' in tools[0].parameters, false)
  assert.deepEqual(hooks, ['transform_llm_output', 'subagent_start', 'subagent_stop'])
})

test('a Hermes hook goes to the plugins that handle it: a card becomes text on Telegram, and the app chat and plain words are left alone', async () => {
  const reply = `Shipped.\n\n${CARD}`
  const transform = (args: object) => call('/hooks/transform_llm_output', { args, origin: { platform: 'telegram', chat_id: '123' } }).then((res) => res.json())
  assert.deepEqual(await transform({ response_text: reply, platform: 'telegram', session_id: 's', turn_id: 't' }), { result: 'Shipped.\n\n**Deploy #142**' })
  assert.deepEqual(await transform({ response_text: reply, platform: 'api_server' }), { result: null })
  assert.deepEqual(await transform({ response_text: 'Plain.', platform: 'slack' }), { result: null })
})

test('a Slack card button comes back as the person\'s reply in that thread; other actions are not ours', async () => {
  const body = { channel: { id: 'D0DM' }, message: { ts: '171.01' }, user: { id: 'U1' }, team: { id: 'T1' } }
  const agent = { id: 'ag_hookagnt', owner_id: 'usr_hookownr', net: 91 }
  assert.deepEqual(await runSlackAction({ agent, body: { body, action: { action_id: 'card:ok', value: 'Approve' } } }), {
    inject: { text: 'Approve', origin: { platform: 'slack', chat_id: 'D0DM', chat_type: 'dm', user_id: 'U1', thread_id: '171.01', scope_id: 'T1' } },
  })
  assert.deepEqual(await runSlackAction({ agent, body: { body, action: { action_id: 'other:x' } } }), {})
  await assert.rejects(runSlackAction({ agent, body: { body: {} } }), { status: 400 })
})

test('hooks no plugin handles and unknown tools are 404, and a request that does not fit is 400', async () => {
  assert.equal((await call('/hooks/nope', {})).status, 404)
  assert.equal((await call('/tools/nope', { args: {} })).status, 404)
  assert.equal((await call('/hooks/transform_llm_output', { args: 'nope' })).status, 400)
})

test('an agent\'s Hermes reports each turn\'s start and end, which keeps a restart waiting while the turn runs', async () => {
  assert.equal((await call('/turn-state', { turn: 'tu_hook1', state: 'start' })).status, 200)
  assert.equal(activity.inTurn('ag_hookagnt'), true)
  assert.equal((await call('/turn-state', { turn: 'tu_hook1', state: 'end' })).status, 200)
  assert.equal(activity.inTurn('ag_hookagnt'), false)
  assert.equal((await call('/turn-state', { turn: '', state: 'later' })).status, 400)
})
