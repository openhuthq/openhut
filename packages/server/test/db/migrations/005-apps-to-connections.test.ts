import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'kysely'
import { appsToConnections } from '../../../src/db/migrations/005-apps-to-connections.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { addPeople } from '../../server/people.ts'

test('waiting requests and shared templates from before keep working under the new name, and a second start changes nothing', async () => {
  await migrate()
  await addPeople({ id: 'usr_conrename', email: 'conrename@example.com', role: 'owner', removed_at: null })
  await db.insertInto('agent').values({ id: 'ag_conrename', name: 'Ops', model: 'sonnet', owner_id: 'usr_conrename', instructions: '#', channel_key: 'k', net: 96 }).execute()
  const ask = { agent_id: 'ag_conrename', title: 'Connect Linear', why: 'To file issues', origin: '{}' }
  await db.insertInto('ask').values([
    { ...ask, id: 'ask_conrename1', kind: 'connect_app', input: JSON.stringify({ app: 'linear', permissions: { create: 'allow' } }) },
    { ...ask, id: 'ask_conrename2', kind: 'add_secret', input: JSON.stringify({ name: 'KEY' }) },
  ]).execute()
  await db.insertInto('template').values({ id: 'tpl_conrename', agent_id: 'ag_conrename', name: 'Ops', face: null, summary: '', instructions: '#', connections: [], shared_by: 'conrename@example.com' }).execute()
  await sql`alter table template add column apps text[] not null default '{}'`.execute(db)
  await sql`update template set apps = '{github,linear}'`.execute(db)
  await db.deleteFrom('migration').where('id', '=', appsToConnections.id).execute()
  const saved = async () => ({
    asks: (await db.selectFrom('ask').select(['kind', 'input']).where('agent_id', '=', 'ag_conrename').orderBy('id').execute()).map((row) => [row.kind, JSON.parse(row.input)]),
    template: await db.selectFrom('template').selectAll().where('id', '=', 'tpl_conrename').executeTakeFirstOrThrow(),
  })
  await migrate()
  const after = await saved()
  assert.deepEqual(after.asks, [['add_connection', { kind: 'linear', permissions: { create: 'allow' } }], ['add_secret', { name: 'KEY' }]])
  assert.deepEqual(after.template.connections, ['github', 'linear'])
  assert.equal('apps' in after.template, false)
  await migrate()
  assert.deepEqual(await saved(), after)
})
