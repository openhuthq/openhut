import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'kysely'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { refresh, signIn } from './signed-in.ts'
import { memoryService } from '../../../src/server/agents/memory-service.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople([
  { id: 'usr_memowner', email: 'memowner@example.com', role: 'admin', removed_at: null },
  { id: 'usr_memmembr', email: 'memmember@example.com', role: 'member', removed_at: null },
])
await db.insertInto('agent').values({ id: 'ag_memorytt', name: 'Ops', owner_id: 'usr_memowner', instructions: '# Ops', model: 'claude:sonnet', net: 11, channel_key: seal('k'.repeat(32)), shared: true }).execute()
await db.insertInto('agent').values({ id: 'ag_memprivt', name: 'Private', owner_id: 'usr_memowner', instructions: '# Private', model: 'claude:sonnet', net: 12, channel_key: seal('k'.repeat(32)) }).execute()
const owner = { id: 'usr_memowner', email: 'memowner@example.com', role: 'admin' as const }
const member = { id: 'usr_memmembr', email: 'memmember@example.com', role: 'member' as const }
const change = (action: 'add' | 'replace' | 'remove', text?: string, oldText?: string) => memoryService.change({ agentId: 'ag_memorytt', change: { action, text, oldText } })

signIn({ email: 'memowner@example.com' })
await refresh()

test('an agent with no memory has an empty list', async () => {
  assert.deepEqual(await memoryService.get({ actor: member, agentId: 'ag_memorytt' }), { id: 'ag_memorytt', object: 'memory', agentId: 'ag_memorytt', entries: [], used: 0, limit: 3600 })
})

test('the agent adds, replaces and removes lines, and is told its whole memory after each change', async () => {
  assert.match(await change('add', ' Late means 5 days. '), /Saved.*\n- Late means 5 days\.$/)
  await change('add', 'Refunds need David.')
  assert.match(await change('replace', 'Refunds over $200 need David.', 'Refunds need'), /- Refunds over \$200 need David\./)
  assert.deepEqual(await memoryService.entries('ag_memorytt'), ['Late means 5 days.', 'Refunds over $200 need David.'])
  assert.match(await change('remove', undefined, 'nothing like this'), /No line in your memory contains/)
  await change('remove', undefined, 'Late means')
  assert.deepEqual(await memoryService.entries('ag_memorytt'), ['Refunds over $200 need David.'])
})

test('a change that would go over the limit is refused and changes nothing', async () => {
  assert.match(await change('add', 'a'.repeat(3600)), /over your 3600 character memory/)
  assert.deepEqual(await memoryService.entries('ag_memorytt'), ['Refunds over $200 need David.'])
})

test('a line already saved isn\'t added twice, and a nearly full memory says to merge', async () => {
  assert.match(await change('add', 'refunds over $200   need david.'), /already saved/)
  assert.deepEqual(await memoryService.entries('ag_memorytt'), ['Refunds over $200 need David.'])
  assert.match(await change('add', 'a'.repeat(3600)), /Merge related lines into one with replace/)
  assert.doesNotMatch(await change('add', 'Short line.'), /% full/)
  assert.match(await change('add', 'b'.repeat(3000)), /Your memory is \d+% full: before adding, merge or drop lines\./)
  await change('remove', undefined, 'bbb')
  await change('remove', undefined, 'Short line')
})

test('only someone who can change the agent can edit its memory, and blank lines are refused', async () => {
  await assert.rejects(memoryService.update({ actor: member, agentId: 'ag_memorytt', patch: { entries: ['x'] } }), { status: 403 })
  await assert.rejects(memoryService.update({ actor: owner, agentId: 'ag_memorytt', patch: { entries: ['ok', '  '] } }), { status: 400 })
  await assert.rejects(memoryService.update({ actor: owner, agentId: 'ag_memorytt', patch: { entries: ['a'.repeat(2000), 'b'.repeat(2000)] } }), { status: 400, message: /over the 3,600 limit/ })
  const memory = await memoryService.update({ actor: owner, agentId: 'ag_memorytt', patch: { entries: [' Depot closes at 18:00 '] } })
  assert.deepEqual(memory.entries, ['Depot closes at 18:00'])
  assert.equal(memory.used, 21)
})

test('someone who can\'t see an agent can\'t read its memory', async () => {
  await assert.rejects(memoryService.get({ actor: member, agentId: 'ag_memprivt' }), { status: 404 })
})

test('at boot, the old Notes and People rows become one list, people first, and the old table goes', async () => {
  await db.insertInto('agent').values({ id: 'ag_oldmemry', name: 'Old', owner_id: 'usr_memowner', instructions: '# Old', model: 'claude:sonnet', net: 13, channel_key: seal('k'.repeat(32)), shared: true }).execute()
  await sql`create table agent_memory (agent_id text not null, target text not null, body text, edited boolean not null default false, primary key (agent_id, target))`.execute(db)
  await sql`insert into agent_memory (agent_id, target, body) values ('ag_oldmemry', 'notes', ${' Late means 5 days.\n§\n\nRefunds need David. \n§\n'}), ('ag_oldmemry', 'people', 'Lena prefers email.')`.execute(db)
  await migrate()
  assert.deepEqual(await memoryService.entries('ag_oldmemry'), ['Lena prefers email.', 'Late means 5 days.', 'Refunds need David.'])
  assert.equal((await sql`select 1 from information_schema.tables where table_name = 'agent_memory'`.execute(db)).rows.length, 0)
})
