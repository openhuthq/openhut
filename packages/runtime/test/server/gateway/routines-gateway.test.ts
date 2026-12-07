import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { gatewayServer } from '../../../src/server/gateway/gateway-server.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { agentToken, seal } from '../../../src/server/platform/secrets.ts'
import { routineService } from '../../../src/server/inbox/routines.ts'
import { inboxService } from '../../../src/server/inbox/inbox-service.ts'
import { activity } from '../../../src/server/gateway/activity.ts'
import { appWakes } from '../../plugins/chat/app-wakes.ts'
import { throughCallTool } from '../../helpers/through-call-tool.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_rtgowner', email: 'rtg@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_rtgagent', name: 'Dev', owner_id: 'usr_rtgowner', instructions: '#', model: 'claude:sonnet', net: 71, channel_key: seal('k'.repeat(48)), awake: true }).execute()
await db.insertInto('channel').values({ id: 'ch_rtgteleg', agent_id: 'ag_rtgagent', kind: 'telegram', status: 'connected', account: '@dev_bot', owner_address: '15550002222', open: true, allowed: '', secrets: '' }).execute()

const { told } = appWakes()
const server = gatewayServer.create().listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const token = agentToken({ id: 'ag_rtgagent', epoch: 0 })
const headers = { authorization: `Agent ${token}`, 'content-type': 'application/json' }
const origin = { platform: 'telegram', chat_id: '15550002222', chat_type: 'dm', chat_name: 'Mo', user_id: '15550002222' }

async function mcp() {
  const client = throughCallTool(new Client({ name: 'hermes', version: '1' }))
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/v1/mcp`), { requestInit: { headers: { authorization: `Agent ${token}` } } }))
  return client
}

const textOf = (result: Awaited<ReturnType<Client['callTool']>>) => (result.content as { text: string }[])[0].text

test('MCP keepalives are not activity, so an idle Cloud computer can pause', async () => {
  await fetch(`${base}/api/v1/mcp`, { method: 'POST', headers: { ...headers, accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) })
  assert.equal(activity.recent(60_000), false)
})

test('the openhut-inbox skill names the four routine tools, and origin is not in the schema describe_tool gives', async () => {
  const client = await mcp()
  const skill = textOf(await client.callTool({ name: 'read_skill', arguments: { name: 'openhut-inbox' } }))
  for (const name of ['schedule_routine', 'list_routines', 'run_routine', 'cancel_routine']) assert.match(skill, new RegExp(`### ${name}\\n`), name)
  const [schedule] = JSON.parse(textOf(await client.callTool({ name: 'describe_tool', arguments: { names: ['schedule_routine'] } }))) as { schema: { properties: Record<string, unknown> } }[]
  assert.deepEqual(Object.keys(schedule?.schema.properties ?? {}).sort(), ['at', 'cron', 'name', 'plan', 'replaces', 'until'])
  await client.close()
})

test('a routine scheduled over MCP from Telegram runs in its own app thread', async () => {
  const client = await mcp()
  const refused = await client.callTool({ name: 'schedule_routine', arguments: { name: 'Remind Mo', plan: 'Board update.', at: new Date(Date.now() + 600_000).toISOString() } })
  assert.equal(refused.isError, true)
  assert.match(textOf(refused), /chat you're in/)
  const scheduled = await client.callTool({ name: 'schedule_routine', arguments: { name: 'Remind Mo', plan: 'Board update. Post it in your Telegram.', cron: '0 9 * * 5', origin } })
  assert.match(textOf(scheduled), /^Scheduled rt_[a-z0-9]+, next .+\. Each run reaches you in its own thread in the OpenHut app\./)
  const id = /rt_[a-z0-9]+/.exec(textOf(scheduled))?.[0] ?? ''
  assert.match(textOf(await client.callTool({ name: 'list_routines', arguments: {} })), new RegExp(`^Times are in \\S+\\.\\n${id} Remind Mo · 0 9 \\* \\* 5 · next `))
  await db.updateTable('inbox_source').set({ next_run_at: new Date(Date.now() - 60_000) }).where('id', '=', id).execute()
  await inboxService.tick()
  assert.match(told[told.length - 1]?.text ?? '', new RegExp(`^Routine ${id}: time for "Remind Mo"`))
  const last = await routineService.lastRun(await db.selectFrom('inbox_source').selectAll().where('id', '=', id).executeTakeFirstOrThrow())
  assert.equal(last?.status, 'open')
  assert.equal(textOf(await client.callTool({ name: 'cancel_routine', arguments: { id, reason: 'Sent' } })), 'Stopped.')
  assert.equal(textOf(await client.callTool({ name: 'list_routines', arguments: {} })), 'No routines.')
  await client.close()
  server.close()
})
