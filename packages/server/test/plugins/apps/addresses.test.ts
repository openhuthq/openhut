import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseAddress, firstAddress, readable } from '../../../src/plugins/apps/addresses.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'

test('addresses are DNS labels, with reserved names kept free', () => {
  assert.equal(readable('Ops'), 'ops')
  assert.equal(readable('  Café + Sales   '), 'cafe-sales')
  assert.equal(readable('Admin'), 'admin-app')
  assert.equal(readable('🍜'), 'team-app')
})

test('two teams can both use ops, but two apps in the same team cannot take each other’s links', async () => {
  await migrate()
  const add = async (org: string, id: string) => orgScope.run(org, async () => {
    await db.insertInto('team_app').values({ id, title: 'Ops', bot: '', slug: 'ops-' + id.slice(4), resources: '{}', release: 'rev_1', html: '', version: 0, viewers: [] }).execute()
    return firstAddress({ db, id, name: 'Ops' })
  })
  assert.equal(await add('org_one', 'app_11111111'), 'ops')
  assert.equal(await add('org_two', 'app_22222222'), 'ops')
  assert.deepEqual((await Promise.all([add('org_one', 'app_33333333'), add('org_one', 'app_44444444')])).sort(), ['ops-2', 'ops-3'])
  await orgScope.run('org_one', async () => {
    const name = 'ops-11111111'
    const change = (name: string) => chooseAddress({ db, id: 'app_33333333', name })
    await assert.rejects(change(name), /Another app/)
    await assert.rejects(change('api'), /reserved/)
    for (const bad of ['a--b', 'a.b', '-ops', 'ops-', 'x'.repeat(64)]) await assert.rejects(change(bad), /hyphens/)
    assert.equal(await change('my-ops'), true)
    assert.equal(await change('my-ops'), false)
    await db.deleteFrom('team_app').where('id', '=', 'app_33333333').execute()
    assert.equal(await db.selectFrom('team_app_address').select('name').where('name', '=', 'my-ops').executeTakeFirst(), undefined)
  })
})
