import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'kysely'
import { asks, forgetSecrets } from '../../src/core/asks.ts'
import { agentService } from '../../src/server/agents/agent-service.ts'
import { runSet } from '../../src/server/agents/run-set.ts'
import { channelService } from '../../src/server/channels/channel-service.ts'
import { connectionService } from '../../src/server/connections/connection-service.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { fakeAgentd, refresh, signIn } from '../server/agents/signed-in.ts'
import { appWakes } from '../plugins/chat/app-wakes.ts'
import { addPeople } from '../server/people.ts'

fakeAgentd()
await migrate()
await addPeople([
  { id: 'usr_asadmin', email: 'admin@example.com', name: 'Admin', role: 'owner', removed_at: null },
  { id: 'usr_asowner', email: 'owner@example.com', name: 'Owner', role: 'member', removed_at: null },
  { id: 'usr_asother', email: 'other@example.com', name: 'Other', role: 'member', removed_at: null },
])
signIn()
runSet.watch()
await refresh()
const admin = { id: 'usr_asadmin', email: 'admin@example.com', role: 'owner' as const }
const owner = { id: 'usr_asowner', email: 'owner@example.com', role: 'member' as const }
const other = { id: 'usr_asother', email: 'other@example.com', role: 'member' as const }
const { settled } = appWakes()
const ops = await agentService.create({ actor: owner, name: 'Ops', shared: true })
await refresh()
await db.insertInto('connection').values({ id: 'con_asksecret', kind: 'mcp', name: 'Vault', owner_id: owner.id, config: '' }).execute()

const FAKE = 'fake-value'
const CHANNEL = { kind: 'telegram', botToken: `123456789:${FAKE}-aaaaaaaaaaaaaaaaaaaaaaaaaaaa` }
const CALL = { connectionId: 'con_asksecret', tool: 'save', name: 'save', arguments: { repo: 'acme/web', apiKey: FAKE, db: `postgres://app:${FAKE}@db.example.com/app`, sql: 'select 1;\npassword = 2; drop table users' } }
const idIn = (text: string) => /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''
const send = async ({ kind, input }: { kind: string; input: object }) => idIn(await asks.create({ agentId: ops.id, kind, input, description: 'Needed for the job', origin: { platform: 'api_server', chat_id: ops.id } }))
const stored = async (id: string) => (await db.selectFrom('ask').select('input').where('id', '=', id).executeTakeFirstOrThrow()).input

test.afterEach(async () => {
  await settled()
  mock.restoreAll()
  await db.deleteFrom('ask').execute()
})

test('a secret in an ask never leaves the server, for the owner, another person or an admin', async () => {
  const ids = [await send({ kind: 'add_channel', input: CHANNEL }), await send({ kind: 'call_tool', input: CALL })]
  for (const actor of [owner, other, admin]) {
    const listed = await asks.list({ actor, agentId: ops.id })
    assert.equal(listed.length, 2)
    assert.doesNotMatch(JSON.stringify([listed, await asks.waiting({ actor })]), new RegExp(FAKE))
  }
  for (const id of ids) assert.doesNotMatch(JSON.stringify([await asks.get({ actor: owner, id }), await asks.remind({ actor: owner, id, at: null })]), new RegExp(FAKE))
  assert.deepEqual((await asks.get({ actor: owner, id: ids[0]! })).input, { kind: 'telegram', allowed: [] })
  assert.deepEqual((await asks.get({ actor: owner, id: ids[1]! })).input.arguments, { ...CALL.arguments, apiKey: '[hidden]', db: 'postgres://app:[hidden]@db.example.com/app' }, 'the rest of the call stays readable')
})

test('approving uses the token the browser never had, then forgets it', async () => {
  const create = mock.method(channelService, 'create', async () => undefined)
  const id = await send({ kind: 'add_channel', input: CHANNEL })
  const done = await asks.approve({ actor: owner, id, answer: { kind: 'telegram', allowed: [] } })
  assert.equal(done.status, 'done')
  assert.equal((create.mock.calls[0]?.arguments as unknown as [{ botToken: string }])[0].botToken, CHANNEL.botToken)
  assert.doesNotMatch(JSON.stringify(done) + await stored(id), new RegExp(FAKE))
})

test('an approved call runs with its real arguments, and keeps what the push check reads', async () => {
  const call = mock.method(connectionService, 'callApproved', async () => ({ text: 'Saved', isError: false }))
  const id = await send({ kind: 'call_tool', input: CALL })
  await asks.approve({ actor: owner, id, answer: { always: false } })
  assert.deepEqual(call.mock.calls[0]?.arguments[0]?.args, CALL.arguments)
  assert.doesNotMatch(await stored(id), new RegExp(FAKE))
  assert.equal(JSON.parse(await stored(id)).arguments.repo, 'acme/web')
})

test('a failed approval keeps the token for the next try; declining or expiring forgets it', async () => {
  mock.method(channelService, 'create', async () => { throw new Error('Telegram is down') })
  const id = await send({ kind: 'add_channel', input: CHANNEL })
  await assert.rejects(asks.approve({ actor: owner, id }))
  assert.match(await stored(id), new RegExp(FAKE))
  await asks.decline({ actor: owner, id })
  assert.doesNotMatch(await stored(id), new RegExp(FAKE))
  const late = await send({ kind: 'add_channel', input: CHANNEL })
  await db.updateTable('ask').set({ expires_at: new Date(0) }).where('id', '=', late).execute()
  await asks.sweep()
  assert.doesNotMatch(await stored(late), new RegExp(FAKE))
})

test('old answered asks lose their secrets at boot, open ones keep them, and a second boot changes nothing', async () => {
  const input = JSON.stringify(CHANNEL)
  const old = { agent_id: ops.id, kind: 'add_channel', input, title: 'Add Telegram', why: 'Old.', origin: '{"platform":"api_server","chat_id":"x"}' }
  await db.insertInto('ask').values([{ ...old, id: 'chg_asdone01', status: 'done' }, { ...old, id: 'chg_asopen01', status: 'open' }]).execute()
  await db.schema.createTable('change_request').addColumn('id', 'text').addColumn('input', 'text').execute()
  await sql`insert into change_request (id, input) values ('chg_asdone01', ${input}), ('chg_asopen01', ${input})`.execute(db)
  const before = async () => (await sql<{ id: string; input: string }>`select id, input from ask union all select id, input from change_request order by id`.execute(db)).rows
  await forgetSecrets()
  const once = await before()
  assert.deepEqual(once.map((row) => [row.id, row.input.includes(FAKE)]), [['chg_asdone01', false], ['chg_asdone01', false], ['chg_asopen01', true], ['chg_asopen01', true]])
  await forgetSecrets()
  assert.deepEqual(await before(), once)
  await db.schema.dropTable('change_request').execute()
})
