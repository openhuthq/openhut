import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'kysely'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { refresh, signIn } from './signed-in.ts'
import { memory, settingsMemory as settings, recall } from '../../../src/server/memory/index.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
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
signIn({ email: owner.email })
await refresh()

test('at boot, the old Notes and People rows become one list, people first, and the old table goes', async () => {
  await db.insertInto('agent').values({ id: 'ag_oldmemry', name: 'Old', owner_id: 'usr_memowner', instructions: '# Old', model: 'claude:sonnet', net: 13, channel_key: seal('k'.repeat(32)), shared: true }).execute()
  await sql`create table agent_memory (agent_id text not null, target text not null, body text, edited boolean not null default false, primary key (agent_id, target))`.execute(db)
  await sql`insert into agent_memory (agent_id, target, body) values ('ag_oldmemry', 'notes', ${' Late means 5 days.\n§\n\nRefunds need David. \n§\n'}), ('ag_oldmemry', 'people', 'Lena prefers email.')`.execute(db)
  await migrate()
  assert.deepEqual((await settings.archive(owner)).find((note) => note.id === 'ag_oldmemry')?.entries, ['Lena prefers email.', 'Late means 5 days.', 'Refunds need David.'])
  assert.deepEqual(await settings.archive(member), [])
  assert.deepEqual((await recall('refunds')).passages, [])
  await assert.rejects(settings.import(member, 'ag_oldmemry', 'Lena prefers email.'), { status: 404 })
  assert.equal((await sql`select 1 from information_schema.tables where table_name = 'agent_memory'`.execute(db)).rows.length, 0)
})

test('six marketing bots share linked decisions and results, with source deduplication, conflicts and history', async () => {
  const bots = ['Head of Marketing','Analyst','Copywriter','SEO','Advertising','Social']
  const page = (body: string, id = 'new1', title = 'Launch plan') => ({ title, topic: 'Marketing', body, id, links: [] })
  const bot = (id: number, event: string, plan: unknown) => memory({ id: String(id), author: bots[id]!, event, source: 'Chat' }, async () => plan)
  const original = await bot(0,'brief',{ kind:'edit', summary:'Launch', pages:[page('Public launch January 15')] }).remember('Public launch January 15')
  const correction = bot(1,'date',{ kind:'edit', summary:'Date changed', pages:[page('Public launch January 22',original.page)] })
  const updated = await correction.remember('Abed moved the launch to January 22',original.page)
  for (const id of [2,3,4,5]) {
    const [answer] = (await bot(id,'read',null).recall('When is the public launch?')).passages
    assert.equal(answer?.text,'Public launch January 22')
    assert.equal(answer?.revision,updated.revision)
  }
  assert.equal((await bot(1,'brief',{kind:'edit',summary:'Old',pages:[page('January 15',original.page)]}).remember('Old brief for launch')).status,'unchanged')
  await bot(2, 'signup', { kind: 'edit', summary: 'Define signups', pages: [
    { ...page('One verified email per customer', 'new1', 'Signup rules'), topic: 'Reporting', links: [original.page] },
  ] }).remember('Define a signup')
  const version = (await settings.history()).find((v) => v.revision === updated.revision)!
  assert.equal(version.changes[0]?.before?.body, 'Public launch January 15')
  assert.equal(version.changes[0]?.after?.body, 'Public launch January 22')
  assert.equal(version.actorId,'1')
  assert.equal((await recall('Signup')).passages[0]?.title,'Signup rules')
  const conflict = await bot(2,'uncertain',{ kind:'conflict',id:original.page,question:'Which public date?' }).remember('Contradictory sources')
  assert.equal(conflict.status,'conflict')
  assert.equal((await recall('Launch')).passages[0]?.uncertainty,'Which public date?')
  const count = (await settings.history()).length
  await assert.rejects(bot(3,'invalid',{}).remember('a malformed response'),{status:503})
  await assert.rejects(bot(4,'sensitive',{}).remember('password: private'),{status:400})
  assert.equal((await settings.history()).length,count)
  await orgScope.run('org_elsewhere',async () => {
    assert.deepEqual(await settings.list(),[])
    assert.deepEqual(await settings.history(),[])
    assert.deepEqual((await recall('Launch')).passages,[])
  })
})

test('a concurrent edit triggers re-planning, merged pages keep their original links', async () => {
  const source = { id: 'ag_one', author: 'Analyst', source: 'Chat' }
  let calls = 0
  const result = await memory(source, async ({ current }) => {
    calls++
    const page = current.find((p) => p.title === 'Signup rules')!
    if (calls === 1) await memory(source, async () => ({ kind: 'edit', summary: 'Trials', pages: [{ ...page, body: page.body + ' including trials' }] })).remember('Count trials')
    return {kind:'edit',summary:'Count',pages:[{...page,body:page.body+' · January signups 50'}]}
  }).remember('January signups 50')
  assert.equal(calls,2)
  const latest = (await settings.list()).find((p) => p.id === result.page)!
  assert.match(latest.body,/including trials · January signups 50/)
  const extra = await memory(source, async () => ({ kind: 'edit', summary: 'Report', pages: [{ id:'new1', title:'Duplicate',topic:'Reporting',body:'January signups 50',links:[] }] })).remember('New marketing report')
  const merged = await memory(source,async () => ({kind:'edit',summary:'Merge',pages:[{...latest,title:'Signups'}],merges:[{from:extra.page,into:latest.id}]})).remember('Consolidate duplicate reporting pages')
  assert.equal((await settings.list()).find((p) => p.id === extra.page)?.redirect,latest.id)
  assert.equal((await settings.history()).find((v) => v.revision === merged.revision)?.changes.length,2)
})
