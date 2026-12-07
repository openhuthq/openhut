import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { asks } from '../../../src/core/asks.ts'
import { connectionService } from '../../../src/server/connections/connection-service.ts'
import { gatewayServer } from '../../../src/server/gateway/gateway-server.ts'
import { permissions } from '../../../src/server/permissions/permissions.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { agentToken, seal } from '../../../src/server/platform/secrets.ts'
import { fakeAgentd, refresh, signIn } from '../agents/signed-in.ts'
import { fakeDigitalOcean } from './fixtures/fake-digitalocean.ts'
import { appCall } from '../../../src/server/threads/work.ts'
import { appWakes } from '../../plugins/chat/app-wakes.ts'
import { throughCallTool } from '../../helpers/through-call-tool.ts'
import { addPeople } from '../people.ts'

fakeAgentd()
const digitalocean = await fakeDigitalOcean()
await migrate()
const owner = { id: 'usr_doowner', email: 'do@example.com', role: 'owner' as const }
await addPeople({ id: owner.id, email: owner.email, role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_doagent', name: 'Database', owner_id: owner.id, instructions: '#', model: 'claude:sonnet', net: 73, channel_key: seal('k'.repeat(48)), awake: false }).execute()
await db.insertInto('connection').values({ id: 'cn_dofake0001', kind: 'mcp', name: 'DigitalOcean', owner_id: owner.id, config: seal(JSON.stringify({ url: digitalocean?.url ?? 'http://192.0.2.1/mcp' })) }).execute()
await db.insertInto('connection_access').values({ id: 'gr_dofake0001', connection_id: 'cn_dofake0001', agent_id: 'ag_doagent', created_at: new Date() }).execute()
signIn({ email: owner.email })
await refresh()
appWakes()

const server = gatewayServer.create().listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
const client = throughCallTool(new Client({ name: 'hermes', version: '1' }))
await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/mcp`), { requestInit: { headers: { authorization: `Agent ${agentToken({ id: 'ag_doagent', epoch: 0 })}` } } }))
const invoke = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name: 'call_tool', arguments: { description: 'Check the cluster', name: 'mcp_mcp_invoke_tool', arguments: { name, arguments: args }, origin: { platform: 'api_server', chat_id: 'openhut-dosession' } } }) as { content: { text: string }[]; isError?: boolean }
  return { text: result.content[0].text, isError: result.isError === true }
}
const skip = digitalocean ? false : 'no non-loopback address to serve the fake MCP server on'
test.after(() => { void client.close(); server.close(); digitalocean?.close() })

test('each call through a catch-all tool follows the permission of the action it runs', { skip }, async () => {
  const fake = digitalocean!
  const read = await invoke('databases/db-cluster-list')
  assert.deepEqual(read, { text: '{"ran":"databases/db-cluster-list"}', isError: false })

  const deleted = await invoke('databases/db-cluster-delete')
  assert.match(deleted.text, /^Not allowed: your owner set Delete a database on DigitalOcean to Never/)

  await permissions.set({ actor: owner, agentId: 'ag_doagent', connectionId: 'cn_dofake0001', tools: ['*delete'], state: 'ask' })
  const asked = await invoke('databases/db-cluster-delete')
  assert.match(asked.text, /^Asked for approval \(ask_[a-z0-9]+\): Delete a database in DigitalOcean\./)

  const unknown = await invoke('apps/app-mystery')
  assert.match(unknown.text, /: Use DigitalOcean app mystery\./)
  assert.deepEqual(fake.invoked, ['databases/db-cluster-list'])

  const unnamed = await client.callTool({ name: 'call_tool', arguments: { description: 'Sneaky', name: 'mcp_mcp_invoke_tool', arguments: { name: '*read' }, origin: { platform: 'api_server', chat_id: 'openhut-dosession' } } }) as { content: { text: string }[] }
  assert.match(unnamed.content[0].text, /^Asked for approval/)

  const id = /ask_[a-z0-9]+/.exec(asked.text)?.[0] ?? ''
  assert.equal((await asks.get({ actor: owner, id })).input.destructive, true)
  await assert.rejects(asks.approve({ actor: owner, id, answer: { always: true } }), /can only be allowed once/)
  await asks.approve({ actor: owner, id, answer: { always: false } })
  assert.deepEqual(fake.invoked, ['databases/db-cluster-list', 'databases/db-cluster-delete'])
  assert.equal(fake.lookups.filter((each) => each.endsWith('databases/db-cluster-delete')).length, 2)

  const listed = await permissions.list({ agentId: 'ag_doagent', connectionId: 'cn_dofake0001', tools: await connectionService.specs({ actor: owner, connectionId: 'cn_dofake0001' }) })
  assert.ok(!listed.some((each) => each.name === 'mcp_invoke_tool'))
  assert.deepEqual(listed.filter((each) => each.name.includes('/')).map((each) => [each.name, each.group, each.permission]), [
    ['databases/db-cluster-list', 'read', 'allow'],
    ['databases/db-cluster-delete', 'delete', 'deny'],
    ['apps/app-mystery', 'other', 'ask'],
  ])
})

test('the chat names a catch-all call by the action it ran, with that action\'s kind and outcome', { skip }, () => {
  const calls = connectionService.callsSince({ agentId: 'ag_doagent', since: 0 }).map(appCall)
  assert.deepEqual(calls.map((call) => [call.label, call.past, call.kind, call.status]), [
    ['List databases in DigitalOcean', 'Listed databases in DigitalOcean', 'read', 'done'],
    ['Delete a database in DigitalOcean', 'Deleted a database in DigitalOcean', 'delete', 'blocked'],
    ['Delete a database in DigitalOcean', 'Deleted a database in DigitalOcean', 'delete', 'asked'],
    ['Use DigitalOcean app mystery', 'Used DigitalOcean app mystery', 'other', 'asked'],
    ['Use DigitalOcean', 'Used DigitalOcean', 'other', 'asked'],
    ['Delete a database in DigitalOcean', 'Deleted a database in DigitalOcean', 'delete', 'done'],
  ])
  assert.equal(calls[1].error, 'Set to Never in DigitalOcean.')
  assert.equal(calls[0].output, '{"ran":"databases/db-cluster-list"}')
})

test('an unlabeled read runs with no ask, and a call that doesn\'t match the action\'s schema goes back to the agent instead of the owner', { skip }, async () => {
  const fake = digitalocean!
  const open = async () => (await db.selectFrom('ask').select('id').where('agent_id', '=', 'ag_doagent').where('status', '=', 'open').execute()).length
  const before = await open()
  assert.deepEqual(await invoke('insights/insights-alert-rule-list'), { text: '{"ran":"insights/insights-alert-rule-list"}', isError: false })

  const bad = await invoke('databases/db-cluster-create', { Region: 'fra1' })
  assert.equal(bad.isError, true)
  assert.match(bad.text, /^Not asked: the arguments for databases\/db-cluster-create don't match its schema/)
  assert.match(bad.text, /Label/)
  assert.equal(await open(), before)

  const good = await invoke('databases/db-cluster-create', { Region: 'fra1', Label: 'staging' })
  assert.match(good.text, /^Asked for approval/)
  assert.equal(await open(), before + 1)
  assert.ok(!fake.invoked.includes('databases/db-cluster-create'))
})
