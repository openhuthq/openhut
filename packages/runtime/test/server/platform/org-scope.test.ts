import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'kysely'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../people.ts'

const owner = () => orgScope.run('org_scopea', () => addPeople({ id: 'usr_scope', email: 'scope@example.com', role: 'owner' }))
const agent = (id: string, net: number) => ({ id, name: id, owner_id: 'usr_scope', instructions: '#', model: 'sonnet', net, channel_key: seal('k'.repeat(48)) })

test('two orgs share every table and see nothing of each other', async () => {
  await migrate()
  await owner()
  await orgScope.run('org_scopea', () => db.insertInto('agent').values(agent('ag_scopea1', 201)).execute())
  await orgScope.run('org_scopeb', () => db.insertInto('agent').values(agent('ag_scopeb1', 202)).execute())
  await orgScope.run('org_scopea', () => db.insertInto('channel').values({ id: 'ch_scopea1', agent_id: 'ag_scopea1', kind: 'discord', status: 'linking', account: null, owner_address: '', open: false, allowed: '', secrets: '' }).execute())

  const read = (org: string) => orgScope.run(org, () => db.selectFrom('agent').select('id').where('id', 'like', 'ag_scope%').execute())
  assert.deepEqual((await read('org_scopea')).map((row) => row.id), ['ag_scopea1'])
  assert.deepEqual((await read('org_scopeb')).map((row) => row.id), ['ag_scopeb1'])

  const joined = await orgScope.run('org_scopeb', () => db.selectFrom('agent').leftJoin('channel', 'channel.agent_id', 'agent.id').select(['agent.id', 'channel.id as channel']).where('agent.id', 'like', 'ag_scope%').execute())
  assert.deepEqual(joined, [{ id: 'ag_scopeb1', channel: null }])

  const renamed = await orgScope.run('org_scopeb', () => db.updateTable('agent').set({ name: 'taken' }).where('id', '=', 'ag_scopea1').executeTakeFirst())
  assert.equal(renamed.numUpdatedRows, 0n)
  const removed = await orgScope.run('org_scopeb', () => db.deleteFrom('agent').where('id', '=', 'ag_scopea1').executeTakeFirst())
  assert.equal(removed.numDeletedRows, 0n)

  const { rows } = await orgScope.everywhere(() => sql<{ id: string; org_id: string }>`select id, org_id from agent where id like 'ag_scope%' order by id`.execute(db))
  assert.deepEqual(rows, [{ id: 'ag_scopea1', org_id: 'org_scopea' }, { id: 'ag_scopeb1', org_id: 'org_scopeb' }])
})

test('settings with one name are kept apart per org', async () => {
  await migrate()
  const set = (org: string, value: string) => orgScope.run(org, () => db.insertInto('setting').values({ name: 'team_name', value }).onConflict((oc) => oc.column('name').doUpdateSet({ value })).execute())
  await set('org_scopea', 'Acme')
  await set('org_scopeb', 'Bolt')
  await set('org_scopea', 'Acme 2')
  const read = (org: string) => orgScope.run(org, () => db.selectFrom('setting').select('value').where('name', '=', 'team_name').executeTakeFirst())
  assert.equal((await read('org_scopea'))?.value, 'Acme 2')
  assert.equal((await read('org_scopeb'))?.value, 'Bolt')
})

test('a query with no org fails once there are several orgs, unless it reads only shared tables', async () => {
  await migrate()
  orgScope.single = false
  try {
    await assert.rejects(db.selectFrom('agent').select('id').execute(), /no org set/)
    await assert.rejects(db.selectFrom('session').innerJoin('member', 'member.account_id', 'session.account_id').select('session.id').execute(), /no org set/)
    assert.deepEqual(await db.selectFrom('session').select('id').where('id', '=', 'ses_none').execute(), [])
  } finally {
    orgScope.single = true
  }
})

test('a response that carries another org’s row is refused', async () => {
  await migrate()
  await owner()
  await orgScope.run('org_scopec', () => db.insertInto('agent').values(agent('ag_scopec1', 203)).execute())
  const seen = await orgScope.track('org_scoped', async () => {
    await sql`select * from agent where id = 'ag_scopec1'`.execute(db)
    return orgScope.seen()
  })
  assert.deepEqual([...seen ?? []], ['org_scopec'])
})

test('in Cloud a request finds its org by slug, and an org API without one is a 404', async () => {
  const { default: Fastify } = await import('fastify')
  const { answerErrors } = await import('../../../src/server/platform/http-error.ts')
  orgScope.single = false
  orgScope.remember({ id: 'org_scopee', slug: 'acme' })
  try {
    const app = Fastify({ rewriteUrl: orgScope.rewriteUrl })
    answerErrors(app)
    orgScope.hooks(app)
    app.get('/api/agents', async () => ({ org: orgScope.current() }))
    app.get('/api/cloud/me', async () => ({ org: orgScope.maybe() ?? null }))
    assert.deepEqual((await app.inject({ url: '/acme/api/agents' })).json(), { org: 'org_scopee' })
    assert.equal((await app.inject({ url: '/api/agents' })).statusCode, 404)
    assert.equal((await app.inject({ url: '/nobody/api/agents' })).statusCode, 404)
    assert.deepEqual((await app.inject({ url: '/api/cloud/me' })).json(), { org: null })
    await app.close()
  } finally {
    orgScope.forget('org_scopee')
    orgScope.single = true
  }
})

test('a computer belongs to one org: another org can’t list it, and its token still finds it', async () => {
  await migrate()
  const { admit, newComputerToken } = await import('../../../src/server/computers/computer-service.ts')
  const { sha } = await import('../../../src/server/platform/secrets.ts')
  const token = newComputerToken()
  await orgScope.run('org_scopea', () => db.insertInto('computer').values({ id: 'cm_scopea', name: 'Box A', token_hash: sha(token), expires_at: null }).execute())
  const names = (org: string) => orgScope.run(org, () => db.selectFrom('computer').select('id').where('id', 'like', 'cm_scope%').execute())
  assert.deepEqual(await names('org_scopea'), [{ id: 'cm_scopea' }])
  assert.deepEqual(await names('org_scopeb'), [])
  orgScope.single = false
  try {
    assert.equal((await admit(token))?.row.org_id, 'org_scopea')
  } finally {
    orgScope.single = true
  }
})

test('a computer from before orgs takes the org of the agents running on it', async () => {
  await migrate()
  await owner()
  await orgScope.run('org_scopeb', () => db.insertInto('agent').values({ ...agent('ag_scopeb9', 209), runs_on: 'cm_scopeold' }).execute())
  await orgScope.everywhere(async () => {
    await sql`alter table computer drop column org_id`.execute(db)
    await sql`insert into computer (id, name, token_hash, expires_at) values ('cm_scopeold', 'Old', 'h_old', null), ('cm_scopeidle', 'Idle', 'h_idle', null)`.execute(db)
  })
  await migrate()
  const { rows } = await orgScope.everywhere(() => sql<{ id: string; org_id: string }>`select id, org_id from computer where id in ('cm_scopeold', 'cm_scopeidle') order by id`.execute(db))
  assert.deepEqual(rows, [{ id: 'cm_scopeidle', org_id: 'org_home' }, { id: 'cm_scopeold', org_id: 'org_scopeb' }])
})
