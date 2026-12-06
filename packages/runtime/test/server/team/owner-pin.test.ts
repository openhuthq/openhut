import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.OWNER_EMAIL = 'Boss@Example.com'

const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { teamService } = await import('../../../src/server/team/team-service.ts')

await migrate()

test('OWNER_EMAIL makes that account the owner at boot, once, and nobody can claim the team with a password', async () => {
  assert.equal((await teamService.setup()).open, true)
  await teamService.pinOwner()
  await teamService.pinOwner()
  const owners = await db.selectFrom('person').select(['email', 'pass']).where('role', '=', 'owner').execute()
  assert.deepEqual(owners, [{ email: 'boss@example.com', pass: null }])
  assert.equal((await teamService.setup()).open, false)
  await assert.rejects(teamService.createPerson({ address: 'https://acme.cloud.openhut.dev', email: 'boss@example.com', password: 'a-long-password-123' }), /already has an owner/)
  await assert.rejects(teamService.createPerson({ address: 'https://acme.cloud.openhut.dev', email: 'first@example.com', password: 'a-long-password-123' }), /already has an owner/)
  assert.equal((await db.selectFrom('person').select('pass').where('role', '=', 'owner').executeTakeFirstOrThrow()).pass, null)
})
