import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { normalSlug, oauthHome, orgs, slugCheck, suggestedName } from '../../../src/server/team/orgs.cloud.ts'

await migrate()
await db.insertInto('account').values([{ id: 'acc_cloudok1', email: 'mo@acme.dev', approved_at: new Date() }, { id: 'acc_cloudwt1', email: 'wait@gmail.com' }]).execute()

test('an approved account makes an org it owns; a waiting one is refused', async () => {
  const made = await orgs.create({ accountId: 'acc_cloudok1', name: 'Acme Labs', slug: 'acme-labs' })
  assert.equal(made.slug, 'acme-labs')
  const me = await orgs.me('acc_cloudok1')
  assert.deepEqual(me.orgs, [{ slug: 'acme-labs', name: 'Acme Labs' }])
  assert.equal(me.approved, true)
  assert.deepEqual(me.suggestion, { name: 'Acme', slug: 'acme' })
  assert.equal((await orgScope.run(made.id, () => db.selectFrom('member').select('role').where('account_id', '=', 'acc_cloudok1').executeTakeFirstOrThrow())).role, 'owner')
  await assert.rejects(orgs.create({ accountId: 'acc_cloudwt1', name: 'Mine', slug: 'mine' }), /waitlist/)
})

test('slugs are checked: taken, reserved and invalid are refused', async () => {
  assert.deepEqual(await slugCheck('acme-labs'), { slug: 'acme-labs', available: false, reason: 'taken' })
  assert.deepEqual(await slugCheck('billing'), { slug: 'billing', available: false, reason: 'reserved' })
  assert.equal((await slugCheck('a')).reason, 'invalid')
  assert.equal(normalSlug('  Ácme Co!! '), 'acme-co')
  assert.equal(suggestedName({ email: 'sam@gmail.com', name: 'Sam Lee' }), 'Sam’s team')
  await assert.rejects(orgs.create({ accountId: 'acc_cloudok1', name: 'Again', slug: 'acme-labs' }), /taken/)
})

test('an owner may own three orgs, and deleting one removes its rows', async () => {
  await orgs.create({ accountId: 'acc_cloudok1', name: 'Two', slug: 'acme-two' })
  const third = await orgs.create({ accountId: 'acc_cloudok1', name: 'Three', slug: 'acme-three' })
  await assert.rejects(orgs.create({ accountId: 'acc_cloudok1', name: 'Four', slug: 'acme-four' }), /own 3/)
  await orgScope.run(third.id, () => db.insertInto('setting').values({ name: 'team_name', value: 'Three' }).execute())
  await orgScope.run(third.id, async () => {
    const owner = await db.selectFrom('member').select('id').executeTakeFirstOrThrow()
    await db.insertInto('code').values({ id: 'cod_orgdel1', kind: 'invite', member_id: owner.id, expires_at: new Date(Date.now() + 60_000) }).execute()
  })
  await orgs.remove({ accountId: 'acc_cloudok1', slug: 'acme-three' })
  assert.deepEqual((await orgs.me('acc_cloudok1')).orgs.map((org) => org.slug), ['acme-labs', 'acme-two'])
  assert.equal((await orgScope.everywhere(() => db.selectFrom('setting').select('name').where('org_id', '=', third.id).execute())).length, 0)
  assert.equal(orgScope.slugOf(third.id), undefined)
  await assert.rejects(orgs.remove({ accountId: 'acc_cloudwt1', slug: 'acme-two' }), /no such organization/)
})

test('an owner renames an org address; a taken or invalid one and a non-owner are refused', async () => {
  const org = await orgs.create({ accountId: 'acc_cloudok1', name: 'Renamed', slug: 'acme-old' })
  const renamed = await orgs.rename({ accountId: 'acc_cloudok1', slug: 'acme-old', to: 'acme-new' })
  assert.equal(renamed.slug, 'acme-new')
  assert.equal(orgScope.slugOf(org.id), 'acme-new')
  const single = orgScope.single
  orgScope.single = false
  assert.equal(orgScope.split(`/${org.id}/inbox/x`).org, org.id)
  assert.equal(orgScope.split('/acme-old/inbox/x').org, undefined)
  orgScope.single = single
  await assert.rejects(orgs.rename({ accountId: 'acc_cloudok1', slug: 'acme-new', to: 'acme-labs' }), /taken/)
  await assert.rejects(orgs.rename({ accountId: 'acc_cloudok1', slug: 'acme-new', to: 'a' }), /lowercase/)
  await assert.rejects(orgs.rename({ accountId: 'acc_cloudwt1', slug: 'acme-new', to: 'acme-mine' }), /no such organization/)
})

test('an app sign-in that comes back to the shared callback goes on to its org', async () => {
  const org = await db.selectFrom('org').select('id').where('slug', '=', 'acme-labs').executeTakeFirstOrThrow()
  assert.equal(await oauthHome(`/oauth/callback?code=c1&state=${org.id}.s1`), `/acme-labs/api/connection-authorizations/callback?code=c1&state=${org.id}.s1`)
  assert.equal(await oauthHome('/oauth/callback?code=c1&state=org_nobody.s1'), '/?error=sign-in')
  assert.equal(await oauthHome('/oauth/callback'), '/?error=sign-in')
})
