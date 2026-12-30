import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { asks } from '../../../src/core/asks.ts'
import { connectionService, problemOf, statusOf, toolsShown, type BotTool } from '../../../src/plugins/connections/connection-service.ts'
import { routineService } from '../../../src/plugins/inbox/routines.ts'
import { permissions } from '../../../src/server/permissions/permissions.ts'
import { postgres } from '../../../src/server/integrations/postgres/postgres.ts'
import { mcp } from '../../../src/server/integrations/mcp/mcp.ts'
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
import { appWakes } from '../chat/app-wakes.ts'
import { addPeople } from '../../server/people.ts'

fakeAgentd()
await migrate()
await addPeople({ id: 'usr_permowner', email: 'perm@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_permagent', name: 'Pulse', owner_id: 'usr_permowner', instructions: '#', model: 'claude:sonnet', net: 74, channel_key: seal('k'.repeat(48)), awake: false }).execute()
await db.insertInto('connection').values({ id: 'cn_permdo0001', kind: 'mcp', name: 'DigitalOcean', owner_id: 'usr_permowner', config: seal('{}') }).execute()
signIn({ email: 'perm@example.com' })
await refresh()

const owner = { id: 'usr_permowner', email: 'perm@example.com', role: 'owner' as const }
const bot = { id: 'ag_permagent', owner_id: 'usr_permowner' }
const app = { platform: 'api_server', chat_id: 'openhut-permsession' }
const connection = { id: 'cn_permdo0001', kind: 'mcp' as const, name: 'DigitalOcean' }
const tool = (name: string, annotations: BotTool['spec']['annotations']): BotTool => ({ name: `mcp_${name}`, connection, spec: { name, description: name, schema: {}, annotations } })
const TOOLS = [tool('db-cluster-get', { readOnlyHint: true }), tool('db-cluster-resize', { destructiveHint: false }), tool('db-cluster-delete', { destructiveHint: true })]
mock.method(connectionService, 'tools', async () => TOOLS)
const ran: { tool: string; args: Record<string, unknown> }[] = []
mock.method(connectionService, 'execute', async ({ tool: name, args }: { tool: string; args: Record<string, unknown> }) => {
  ran.push({ tool: name, args })
  return { text: JSON.stringify({ ran: name, password: 'hunter2' }), isError: false }
})
const chat = appWakes()
const told = { at: (index: number) => chat.told.at(index)?.text }
const settle = () => chat.settled()
const idIn = (text: string) => /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''
const events = () => db.selectFrom('tool_call').select(['tool', 'outcome', 'approved_by']).where('agent_id', '=', bot.id).orderBy('id').execute()

test('a read runs at once and its secrets are hidden', async () => {
  const result = await connectionService.call({ bot, name: 'mcp_db-cluster-get', args: {}, reason: 'Check health', origin: app })
  assert.equal(result.isError, false)
  assert.match(result.text, /"password":"\[hidden\]"/)
  assert.doesNotMatch(result.text, /hunter2/)
})

test('a write waits for the OK, runs on approval and the result reaches the bot', async () => {
  const before = ran.length
  const asked = await connectionService.call({ bot, name: 'mcp_db-cluster-resize', args: { size: 'db-s-2vcpu' }, reason: 'Queries are waiting', origin: app })
  assert.match(asked.text, /^Asked for approval \(ask_[a-z0-9]+\): Resize db cluster in DigitalOcean\./)
  assert.equal(ran.length, before)
  const approved = await asks.approve({ actor: owner, id: idIn(asked.text) })
  assert.equal(approved.status, 'done')
  assert.deepEqual(ran.at(-1), { tool: 'db-cluster-resize', args: { size: 'db-s-2vcpu' } })
  await settle()
  assert.match(told.at(-1) ?? '', /Approved and done: Resize db cluster in DigitalOcean\. The result:\n\n\{"ran":"db-cluster-resize","password":"\[hidden\]"\}/)
  assert.deepEqual((await events()).slice(-2), [
    { tool: 'mcp_db-cluster-resize', outcome: 'asked', approved_by: null },
    { tool: 'mcp_db-cluster-resize', outcome: 'allowed', approved_by: 'usr_permowner' },
  ])
})

test('Always allow saves the override, so the next call runs without asking', async () => {
  const asked = await connectionService.call({ bot, name: 'mcp_db-cluster-resize', args: {}, reason: 'Again', origin: app })
  await asks.approve({ actor: owner, id: idIn(asked.text), answer: { always: true } })
  const listed = await permissions.list({ botId: bot.id, connectionId: connection.id, tools: TOOLS.map((each) => each.spec) })
  assert.deepEqual(listed.map((each) => [each.name, each.permission, each.isDefault]), [['db-cluster-get', 'allow', true], ['db-cluster-resize', 'allow', false], ['db-cluster-delete', 'ask', true]])
  const direct = await connectionService.call({ bot, name: 'mcp_db-cluster-resize', args: {}, reason: 'Third time', origin: app })
  assert.match(direct.text, /"ran":"db-cluster-resize"/)
  await permissions.reset({ actor: owner, agentId: bot.id, connectionId: connection.id })
  assert.equal(await permissions.decide({ botId: bot.id, connectionId: connection.id, spec: TOOLS[1].spec }), 'ask')
})

test('Always allow works on an action that can\'t be undone, so its next call runs without asking', async () => {
  const asked = await connectionService.call({ bot, name: 'mcp_db-cluster-delete', args: {}, reason: 'Drop it', origin: app })
  const id = idIn(asked.text)
  assert.equal((await asks.get({ actor: owner, id })).input.destructive, true)
  const [{ card }] = await asks.cards([id])
  assert.ok(Object.values(card.elements).some((element) => element.props.label === 'Always allow'))
  await asks.choose({ actor: owner, id, choice: 'always' })
  assert.equal(ran.at(-1)?.tool, 'db-cluster-delete')
  const direct = await connectionService.call({ bot, name: 'mcp_db-cluster-delete', args: {}, reason: 'Again', origin: app })
  assert.match(direct.text, /"ran":"db-cluster-delete"/)
  await permissions.reset({ actor: owner, agentId: bot.id, connectionId: connection.id })
})

test('Don\'t allow tells the bot and nothing runs; a delete asks first by default', async () => {
  const before = ran.length
  const asked = await connectionService.call({ bot, name: 'mcp_db-cluster-resize', args: {}, reason: 'Bigger', origin: app })
  await asks.decline({ actor: owner, id: idIn(asked.text) })
  await settle()
  assert.match(told.at(-1) ?? '', /Not approved: Resize db cluster in DigitalOcean\./)
  const remove = await connectionService.call({ bot, name: 'mcp_db-cluster-delete', args: {}, reason: 'Clean up', origin: app })
  assert.equal(remove.isError, false)
  await asks.decline({ actor: owner, id: idIn(remove.text) })
  assert.equal(ran.length, before)
  assert.deepEqual((await events()).slice(-2).map((each) => [each.outcome, each.approved_by]), [['asked', null], ['denied', 'usr_permowner']])
})

test('two clicks on Allow once run the call once', async () => {
  const asked = await connectionService.call({ bot, name: 'mcp_db-cluster-resize', args: {}, reason: 'Twice', origin: app })
  const before = ran.length
  const results = await Promise.all([asks.approve({ actor: owner, id: idIn(asked.text) }), asks.approve({ actor: owner, id: idIn(asked.text) })])
  assert.deepEqual(results.map((each) => each.status), ['done', 'done'], 'the second click waits for the first and gets the same answer')
  assert.equal(ran.length, before + 1)
})

test('a routine\'s request: the bot carries on after 30 minutes, the person can still answer for a day', async () => {
  const inRun = mock.method(routineService, 'inRun', async () => true)
  const asked = await connectionService.call({ bot, name: 'mcp_db-cluster-resize', args: {}, reason: 'Night run', origin: app })
  inRun.mock.restore()
  assert.match(asked.text, /in 30 minutes, OpenHut tells you to carry on/)
  const id = idIn(asked.text)
  await db.updateTable('ask').set({ carry_on_at: new Date(Date.now() - 1000) }).where('id', '=', id).execute()
  await asks.sweep()
  await asks.sweep()
  await settle()
  assert.match(told.at(-1) ?? '', /^Nobody has answered yet: Resize db cluster in DigitalOcean\. Carry on without it/)
  const heard = chat.told.length
  assert.equal((await asks.get({ actor: owner, id })).status, 'open')
  await db.updateTable('ask').set({ expires_at: new Date(Date.now() - 1000) }).where('id', '=', id).execute()
  assert.equal((await asks.approve({ actor: owner, id })).status, 'expired')
  await settle()
  assert.equal(chat.told.length, heard, 'it already carried on')
})

test('an app shows a problem only when it needs you: a rejected sign-in or repeated recent failures', async () => {
  const add = (id: string, kind: 'linear' | 'postgres', name: string) => db.insertInto('connection').values({ id, kind, name, owner_id: 'usr_permowner', config: seal('{}'), sign_in: kind === 'linear' }).execute()
  await add('cn_permpg00001', 'postgres', 'postgres')
  await add('cn_permlin0001', 'linear', 'Linear')
  const call = (connectionId: string, outcome: 'allowed' | 'failed', minutesAgo: number, problem: 'auth' | null = null) => db.insertInto('tool_call').values({ agent_id: bot.id, connection_id: connectionId, tool: 'x', reason: 'r', outcome, ms: 1, approved_by: null, problem, at: new Date(Date.now() - minutesAgo * 60_000) }).execute()
  const status = async (id: string) => (await connectionService.get({ actor: owner, id })).status
  await call('cn_permpg00001', 'allowed', 10)
  await call('cn_permpg00001', 'failed', 4)
  assert.equal(await status('cn_permpg00001'), 'connected')
  for (const minutes of [3, 2]) await call('cn_permpg00001', 'failed', minutes)
  assert.equal(await status('cn_permpg00001'), 'failing')
  await call('cn_permpg00001', 'failed', 1, 'auth')
  assert.equal(await status('cn_permpg00001'), 'rejected')
  await call('cn_permlin0001', 'failed', 5, 'auth')
  assert.equal(await status('cn_permlin0001'), 'signed_out')
  await call('cn_permlin0001', 'allowed', 1)
  assert.equal(await status('cn_permlin0001'), 'connected')
  const listed = await connectionService.list({ actor: owner })
  assert.deepEqual(listed.map((each) => each.name).filter((name) => ['DigitalOcean', 'Linear', 'postgres'].includes(name)), ['DigitalOcean', 'Linear', 'postgres'])
  await db.updateTable('connection').set({ reconnected_at: new Date() }).where('id', '=', 'cn_permpg00001').execute()
  assert.equal(await status('cn_permpg00001'), 'connected')
})

test('the status rule: one failed call is the bot\'s business, old failures fade', () => {
  const now = Date.now()
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000)
  const failed = (hoursAgo: number, problem: string | null = null) => ({ at: at(hoursAgo), outcome: 'failed', problem })
  assert.equal(statusOf({ signIn: false, calls: [], now }), 'connected')
  assert.equal(statusOf({ signIn: false, calls: [failed(0)], now }), 'connected')
  assert.equal(statusOf({ signIn: false, calls: [failed(0), failed(1), failed(2)], now }), 'failing')
  assert.equal(statusOf({ signIn: false, calls: [failed(30), failed(31), failed(32)], now }), 'connected')
  assert.equal(statusOf({ signIn: false, calls: [failed(0), { at: at(1), outcome: 'allowed', problem: null }, failed(2)], now }), 'connected')
  assert.equal(statusOf({ signIn: true, calls: [failed(40, 'auth')], now }), 'signed_out')
  assert.equal(statusOf({ signIn: false, calls: [failed(0, 'auth')], now }), 'rejected')
  assert.equal(problemOf('password authentication failed for user "reader"'), 'auth')
  assert.equal(problemOf('The sign-in to mcp.linear.app expired or was revoked. Press Reconnect on its page.'), 'auth')
  assert.equal(problemOf('HTTP 401 Unauthorized'), 'auth')
  assert.equal(problemOf('relation "orders" does not exist'), null)
  assert.equal(problemOf('canceling statement due to statement timeout'), null)
})

test('reconnect swaps the key in place: the same id, its grants and its tool permissions stay', async (t) => {
  t.mock.method(postgres, 'probe', async (dsn: string) => new URL(dsn).host.split(':')[0] + new URL(dsn).pathname)
  const made = await connectionService.create({ actor: owner, kind: 'postgres', name: 'Orders', dsn: 'postgres://reader:old@db-a:5432/orders' })
  await db.insertInto('connection_access').values({ id: 'grt_recon01', connection_id: made.id, agent_id: bot.id, created_at: new Date().toISOString() }).execute()
  await db.insertInto('tool_rule').values({ agent_id: bot.id, connection_id: made.id, tool: 'postgres_query', state: 'allow', changed_by: owner.id }).execute()
  const again = await connectionService.reconnect({ actor: owner, id: made.id, dsn: 'postgres://reader:new@db-b:5432/orders' })
  assert.deepEqual([again.id, again.account], [made.id, 'db-b/orders'])
  assert.equal(connectionService.unsealed((await connectionService.owned({ id: made.id })).config).dsn, 'postgres://reader:new@db-b:5432/orders')
  assert.equal((await db.selectFrom('connection_access').selectAll().where('connection_id', '=', made.id).execute()).length, 1)
  assert.equal((await db.selectFrom('tool_rule').selectAll().where('connection_id', '=', made.id).execute()).length, 1)
  assert.equal((await connectionService.list({ actor: owner })).filter((each) => each.name === 'Orders').length, 1)
})

test('a sign-in app reconnects by signing in again, not with a key', async () => {
  await db.insertInto('connection').values({ id: 'cn_reconlin01', kind: 'linear', name: 'Linear', owner_id: owner.id, config: seal('{}'), sign_in: true }).execute()
  await assert.rejects(connectionService.reconnect({ actor: owner, id: 'cn_reconlin01', token: 'x' }), /signing in/)
})

test('an app page names its tools plainly: lookups hidden behind a catch-all, which shows the actions it reached with their group', () => {
  const spec = (name: string, extra = {}) => ({ name, description: name, schema: {}, ...extra })
  const tools = [spec('find_tools', { annotations: { readOnlyHint: true } }), spec('invoke_tool'), spec('retrieve_schema', { annotations: { readOnlyHint: true } })]
  const shown = (discovered: ReturnType<typeof spec>[]) => toolsShown({ connection, tools, discovered }).map((each) => [each.kind, each.label, each.group])
  assert.deepEqual(shown([]), [['catch_all', 'Any DigitalOcean action', 'other']])
  assert.deepEqual(shown([spec('droplet-list', { description: 'List droplets', annotations: { readOnlyHint: true } }), spec('droplet-delete', { annotations: { title: 'Delete a droplet', destructiveHint: true } })]),
    [['catch_all', 'Any DigitalOcean action', 'other'], ['action', 'List droplets', 'read'], ['action', 'Delete a droplet', 'delete']])
  assert.deepEqual(toolsShown({ connection: { kind: 'linear', name: 'Linear' }, tools: [spec('list_issues'), spec('find_user')], discovered: [] }).map((each) => [each.kind, each.label, each.name]),
    [['tool', 'List issues', 'linear_list_issues'], ['tool', 'Find user', 'linear_find_user']])
})

test('a custom MCP server suggests Sign in only when it asked for one, and its error reads as one sentence', async (t) => {
  const failing = (err: Error) => t.mock.method(mcp, 'probe', async () => { throw err })
  const create = () => connectionService.create({ actor: owner, kind: 'mcp', name: 'Tools', url: 'https://tools.example.com/mcp' })
  failing(new UnauthorizedError())
  await assert.rejects(create(), { message: 'tools.example.com needs a sign-in. Choose Sign in, or check the header.' })
  failing(new Error('Unexpected content type: text/html.'))
  await assert.rejects(create(), { message: 'tools.example.com didn’t answer as an MCP server: Unexpected content type: text/html. Check the address.' })
})

test('calls past the limit wait their turn, a write only when Stop can still take it back', async (t) => {
  t.mock.method(permissions, 'decide', async () => 'allow')
  const held: (() => void)[] = []
  const ran: string[] = []
  t.mock.method(connectionService, 'execute', async ({ args: { as } }: { args: { as: string } }) => {
    ran.push(as)
    await new Promise<void>((resolve) => { held.push(resolve) })
    return { text: 'ok', isError: false }
  })
  const call = ({ tool: name, as, signal }: { tool: string; as: string; signal?: AbortSignal }) => connectionService.call({ bot, name: `mcp_${name}`, args: { as }, reason: 'Work on it', origin: app, signal })
  const stop = new AbortController()
  const first = ['a', 'b', 'c', 'd'].map((as) => call({ tool: 'db-cluster-get', as }))
  while (held.length < 4) await new Promise((resolve) => setTimeout(resolve, 5))
  const read = call({ tool: 'db-cluster-get', as: 'read' })
  const write = call({ tool: 'db-cluster-resize', as: 'write', signal: new AbortController().signal })
  const stopped = assert.rejects(call({ tool: 'db-cluster-resize', as: 'stopped', signal: stop.signal }), { name: 'AbortError' })
  const approved = connectionService.callApproved({ actor: owner, botId: bot.id, connectionId: connection.id, tool: 'db-cluster-resize', args: { as: 'approved' }, reason: 'Resize it' })
  assert.match((await call({ tool: 'db-cluster-resize', as: 'turned away' })).text, /^Busy: 4 calls/)
  assert.deepEqual(ran, ['a', 'b', 'c', 'd'])
  stop.abort()
  const letGo = setInterval(() => held.splice(0).forEach((resolve) => resolve()), 5)
  assert.deepEqual((await Promise.all([...first, read, write, approved])).map((each) => each.isError), Array(7).fill(false))
  await stopped
  clearInterval(letGo)
  assert.deepEqual(ran.slice(4).sort(), ['approved', 'read', 'write'])
})
