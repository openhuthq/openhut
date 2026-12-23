import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { McpScope } from '@openhut/common/team/mcp.ts'
import { asks } from '../../../src/core/asks.ts'
import { apiFor } from '../../../src/plugins/remote/api.ts'
import { remoteTools } from '../../../src/plugins/remote/tools.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import type { Caller } from '../../../src/server/team/identity.ts'
import { fakeDigitalOcean } from '../../server/gateway/fixtures/fake-digitalocean.ts'
import { addPeople } from '../../server/people.ts'

const BOT = 'ag_mcpapps1'
const owner: Caller = { id: 'usr_mcpapps', email: 'mcpapps@example.com', role: 'owner' }
const friend: Caller = { id: 'usr_mcpfrnd', email: 'mcpfrnd@example.com', role: 'member' }
const stranger: Caller = { id: 'usr_mcpstrg', email: 'mcpstrg@example.com', role: 'member' }
const digitalocean = await fakeDigitalOcean()
const skip = digitalocean ? false : 'no non-loopback address to serve the fake MCP server on'
await migrate()
await addPeople([owner, friend, stranger].map((each) => ({ ...each, removed_at: null })))
await db.insertInto('agent').values({ id: BOT, name: 'Ops', owner_id: owner.id, instructions: '#', model: 'sonnet', net: 121, channel_key: seal('k'.repeat(48)) }).execute()
await db.insertInto('agent_access').values({ agent_id: BOT, member_id: friend.id, kind: 'use' }).execute()
await db.insertInto('connection').values({ id: 'cn_mcpapps1', kind: 'mcp', name: 'DigitalOcean', owner_id: owner.id, config: seal(JSON.stringify({ url: digitalocean?.url ?? 'http://192.0.2.1/mcp' })) }).execute()
await db.insertInto('connection_access').values({ id: 'gr_mcpapps1', connection_id: 'cn_mcpapps1', agent_id: BOT, created_at: new Date() }).execute()
const woken = mock.method(inbox, 'receive', async () => BOT)
test.after(() => digitalocean?.close())

const as = ({ caller, waitMs = 0 }: { caller: Caller; waitMs?: number }) => {
  const access = { caller, scopes: new Set(McpScope.options) }
  const tools = remoteTools({ access, waitMs, api: apiFor({ app: Fastify(), access }) })
  return async (name: string, input: object): Promise<string> => {
    const result = await tools[name]!.run(input as never)
    return typeof result === 'string' ? result : result.text
  }
}
const remove = { bot: BOT, name: 'mcp_mcp_invoke_tool', description: 'Delete the old cluster', arguments: { name: 'databases/db-cluster-delete', arguments: {} } }
const requestIn = (text: string) => /^request: (ask_\w+)$/m.exec(text)![1]!

test('an AI app finds a bot’s tools and runs one', { skip }, async () => {
  const mine = as({ caller: owner })
  assert.match(await mine('list_tools', { bot: BOT }), /mcp_mcp_invoke_tool \[DigitalOcean/)
  assert.match(await mine('describe_tool', { bot: BOT, names: ['mcp_mcp_invoke_tool', 'nope'] }), /"schema":.*This bot has no such tool\./)
  assert.equal(await mine('call_tool', { ...remove, arguments: { name: 'databases/db-cluster-list', arguments: {} } }), '{"ran":"databases/db-cluster-list"}')
  assert.match(await mine('call_tool', { ...remove, name: 'delegate' }), /Denied/, 'OpenHut’s own tools stay with the bot')
})

test('a call that asks first waits for the person, then returns the result, without waking the bot', { skip }, async () => {
  digitalocean!.invoked.length = 0
  const asked = await as({ caller: owner })('call_tool', remove)
  assert.match(asked, /^request: ask_\w+\nstate: needs_you\nwaiting for: .+\nopen: http\S+\/inbox$/)
  assert.deepEqual(digitalocean!.invoked, [])
  const id = requestIn(asked)
  const waiting = as({ caller: owner, waitMs: 5000 })('call_tool', remove)
  await asks.approve({ actor: owner, id, answer: { always: false } })
  assert.match(await waiting, new RegExp(`^request: ${id}\\nstate: approved\\n[\\s\\S]*"ran":"databases/db-cluster-delete"`))
  assert.match(await as({ caller: owner })('read_request', { request: id }), /state: approved[\s\S]*"ran"/)
  assert.deepEqual(digitalocean!.invoked, ['databases/db-cluster-delete'])
  assert.equal(woken.mock.callCount(), 0)
})

test('a “no” is told to the app, and nobody else can read the request', { skip }, async () => {
  digitalocean!.invoked.length = 0
  const id = requestIn(await as({ caller: friend })('call_tool', remove))
  await assert.rejects(as({ caller: owner })('read_request', { request: id }), { status: 404 })
  await assert.rejects(as({ caller: friend })('read_request', { request: 'ask_nothing1' }), { status: 404 })
  await asks.decline({ actor: owner, id })
  assert.match(await as({ caller: friend })('read_request', { request: id }), /state: declined/)
  assert.deepEqual(digitalocean!.invoked, [])
})

test('someone who can’t use the bot can’t reach its apps', { skip }, async () => {
  const theirs = as({ caller: stranger })
  for (const [name, input] of [['list_tools', { bot: BOT }], ['describe_tool', { bot: BOT, names: ['x'] }], ['call_tool', remove]] as const) await assert.rejects(theirs(name, input), (err: { status?: number }) => [403, 404].includes(err.status ?? 0), name)
})
