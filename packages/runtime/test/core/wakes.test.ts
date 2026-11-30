import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { wakes } from '../../src/core/wakes.ts'
import { asks } from '../../src/core/asks.ts'
import { gatewayServer } from '../../src/server/gateway/gateway-server.ts'
import { inboxService } from '../../src/server/inbox/inbox-service.ts'
import { threadService } from '../../src/server/threads/thread-service.ts'
import { routineService } from '../../src/server/inbox/routines.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { agentToken, seal } from '../../src/server/platform/secrets.ts'
import { fakeAgentd, refresh, signIn } from '../server/agents/signed-in.ts'
import { appWakes } from '../plugins/chat/app-wakes.ts'

await migrate()
await db.insertInto('person').values({ id: 'usr_wakeownr', email: 'wakes@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values({ id: 'ag_wakeagnt', name: 'Dev', owner_id: 'usr_wakeownr', instructions: '#', model: 'claude:sonnet', net: 93, channel_key: seal('k'.repeat(48)), wanted: 'running' }).execute()
await db.insertInto('channel').values({ id: 'ch_wakewhat', agent_id: 'ag_wakeagnt', kind: 'whatsapp', status: 'connected', account: null, owner_address: '15550004444', open: true, allowed: '', secrets: '' }).execute()
fakeAgentd()
signIn({ email: 'wakes@example.com' })
await refresh()
const owner = { id: 'usr_wakeownr', email: 'wakes@example.com', role: 'owner' as const }
const whatsapp = { platform: 'whatsapp', chat_id: '15550004444@s.whatsapp.net', chat_type: 'dm' }
const app = { platform: 'api_server', chat_id: 'openhut-msg_wakechat' }
appWakes()
const server = gatewayServer.create().listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
const headers = { authorization: `Agent ${agentToken({ id: 'ag_wakeagnt', epoch: 0 })}`, 'content-type': 'application/json' }
const url = (path: string) => `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`
test.after(() => server.close())

test('the Hermes plugin is served the unanswered messages of WhatsApp, Slack and Telegram threads, one wake per thread, never the app\'s', async () => {
  const fromApp = /ask_[a-z0-9]+/.exec(await asks.create({ agentId: 'ag_wakeagnt', kind: 'add_webhook', input: { name: 'Ops' }, description: 'Needed for the job', origin: app }))?.[0] ?? ''
  const fromWhatsApp = /ask_[a-z0-9]+/.exec(await asks.create({ agentId: 'ag_wakeagnt', kind: 'add_webhook', input: { name: 'Op' }, description: 'Needed for the job', origin: whatsapp }))?.[0] ?? ''
  await asks.decline({ actor: owner, id: fromApp })
  await asks.decline({ actor: owner, id: fromWhatsApp })
  const routine = /rt_[a-z0-9]+/.exec(await routineService.schedule({ agentId: 'ag_wakeagnt', input: { name: 'Chase Acme', plan: 'Nudge.', cron: '0 9 * * *', origin: whatsapp } }))?.[0] ?? ''
  await db.updateTable('inbox_source').set({ next_run_at: new Date(Date.now() - 60_000) }).where('id', '=', routine).execute()
  await inboxService.tick()
  const due = await wakes.due({ agentId: 'ag_wakeagnt' })
  assert.equal(due.length, 1, 'both WhatsApp messages wait in one thread')
  assert.match(due[0].id, /^inbox:[0-9a-f]{16}$/)
  assert.ok(due[0].text.startsWith(`[OpenHut ${due[0].id}] `))
  assert.match(due[0].text, /Routine rt_[a-z0-9]+: time for "Chase Acme"[\s\S]*Not approved: Add a webhook named Op\./, 'oldest first: the run was due a minute ago')
  assert.deepEqual(due[0].origin, whatsapp)
  const listed = await (await fetch(url('/wakes'), { headers })).json() as { data: { id: string }[] }
  assert.deepEqual(listed.data.map((wake) => wake.id), [due[0].id])
})

test('a report saves the reply as the closing record: picked changes nothing, said answers the thread once', async () => {
  const [wake] = await wakes.due({ agentId: 'ag_wakeagnt' })
  assert.ok(wake)
  const report = (body: unknown, id = wake.id) => fetch(url(`/wakes/${id}`), { method: 'POST', headers, body: JSON.stringify(body) })
  assert.equal((await report({})).status, 400)
  assert.deepEqual(await (await report({ picked: true })).json(), { object: 'wake', id: wake.id })
  assert.equal((await wakes.due({ agentId: 'ag_wakeagnt' })).length, 1)
  assert.equal((await report({ said: 'Chased.' })).status, 200)
  assert.equal((await report({ said: 'Chased.' })).status, 404, 'a second report finds nothing to answer')
  assert.deepEqual(await wakes.due({ agentId: 'ag_wakeagnt' }), [])
  const thread = (await threadService.hermesThreads('ag_wakeagnt'))[0]
  const said = await threadService.messages(thread)
  assert.deepEqual(said.filter((each) => each.message.role === 'assistant').map((each) => each.message.parts), [[{ type: 'text', text: 'Chased.' }]])
  const routine = (await routineService.list({ actor: owner, agentId: 'ag_wakeagnt' }))[0]
  assert.deepEqual([routine.last?.status, routine.last?.text], ['told', 'Chased.'], 'a routine\'s last run is read from its thread')
})
