import assert from 'node:assert/strict'
import { createPublicKey, verify } from 'node:crypto'
import { test } from 'node:test'
import { person, release, useFakes } from './kit.ts'
import { idToken, jwks, safeReturn, withoutCookie } from '../src/auth.ts'
import { config } from '../src/config.ts'
import { db } from '../src/db.ts'
import { orgs, slugProblem } from '../src/orgs.ts'

useFakes()
await release()

test('people on the waitlist can’t create organizations', async () => {
  const waiting = await person({ approved: false })
  await assert.rejects(orgs.create({ person: waiting.id, slug: 'nope', name: 'Nope' }), /waitlist/)
})

test('each person owns at most 3 organizations, and deleting one frees a place', async () => {
  const owner = await person()
  for (const slug of ['one', 'two', 'three']) await orgs.create({ person: owner.id, slug, name: slug })
  await assert.rejects(orgs.create({ person: owner.id, slug: 'four', name: 'Four' }), /own 3/)
  const one = await db.selectFrom('org').select('key_hash').where('slug', '=', 'one').executeTakeFirstOrThrow()
  assert.equal(one.key_hash, null)
  await orgs.remove({ person: owner.id, slug: 'one' })
  await orgs.create({ person: owner.id, slug: 'four', name: 'Four' })
  assert.deepEqual((await orgs.list(owner.id)).map((org) => org.slug), ['two', 'three', 'four'])
})

test('reserved and malformed addresses are refused, and addresses are unique', async () => {
  for (const slug of ['cloud', 'www', 'api', 'admin', 'app', 'docs', 'status', 'mail', 'internal', 'auth', 'oauth', 'billing', 'settings', 'new', 'assets', 'help']) assert.ok(slugProblem(slug), slug)
  for (const slug of ['-ab', 'ab-', 'Abc', 'a b', 'a--b', 'ab', 'x'.repeat(41), '', 'a.b', 'a_b', 'a/b']) assert.ok(slugProblem(slug), slug)
  assert.equal(slugProblem('acme-2'), null)
  assert.equal(slugProblem('x'.repeat(40)), null)
  const owner = await person()
  const other = await person()
  await orgs.create({ person: owner.id, slug: 'taken', name: 'Taken' })
  await assert.rejects(orgs.create({ person: other.id, slug: 'taken', name: 'Mine' }), /taken/)
})

test('members see the organizations they belong to, found by their path address', async () => {
  const owner = await person()
  const member = await person()
  const made = await orgs.create({ person: owner.id, slug: 'shared', name: 'Shared' })
  await orgs.setMembers({ org: made.id, emails: [member.email] })
  assert.deepEqual((await orgs.list(member.id)).map((org) => [org.slug, org.owner]), [['shared', false]])
  assert.equal(made.address, `${config.url}/shared`)
  assert.equal((await orgs.byAddress(`${config.url}/shared`))?.id, made.id)
  assert.equal(await orgs.byAddress(`${config.url}/shared/x`), undefined)
  assert.equal(await orgs.byAddress(`${config.url}/shared/`), undefined)
  assert.equal(await orgs.byAddress('https://evil.example/shared'), undefined)
})

test('ID tokens are RS256, verify with the published key and carry the organization’s address as audience', async () => {
  const token = await idToken({ claims: { sub: 'p1', aud: `${config.url}/acme`, email: 'a@b.c' } })
  const [head, body, signature] = token.split('.')
  const { keys } = await jwks()
  const key = createPublicKey({ key: keys[0] as import('node:crypto').JsonWebKey, format: 'jwk' })
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature!, 'base64url')))
  const claims = JSON.parse(Buffer.from(body!, 'base64url').toString())
  assert.equal(claims.iss, config.url)
  assert.equal(claims.aud, `${config.url}/acme`)
  assert.ok(claims.exp - claims.iat <= 300)
})

test('the control-plane cookie is stripped and sign-in only returns to our own addresses', () => {
  assert.equal(withoutCookie({ header: 'a=1; oh_cloud=x; b=2', name: 'oh_cloud' }), 'a=1; b=2')
  assert.equal(withoutCookie({ header: 'oh_cloud=x', name: 'oh_cloud' }), undefined)
  assert.equal(safeReturn('https://evil.com/'), '/')
  assert.equal(safeReturn('//evil.com'), '/')
  assert.equal(safeReturn('/\\evil.com'), '/')
  assert.equal(safeReturn(`${config.url}/acme/x`), `${config.url}/acme/x`)
  assert.equal(safeReturn(`${config.url}.evil.com/x`), '/')
})

test('a name becomes an address, avoiding reserved names', async () => {
  const { slugFrom } = await import('../src/orgs.ts')
  assert.equal(slugFrom('Side Project!'), 'side-project')
  assert.equal(slugFrom('  Ünïcode  Café '), 'unicode-cafe')
  assert.equal(slugFrom('!!!'), 'org')
  assert.equal(slugFrom('AI'), 'ai-org')
  assert.equal(slugFrom('x'.repeat(60)).length, 36)
  const owner = await person()
  assert.equal((await orgs.createNamed({ person: owner.id, name: 'Internal' })).slug, 'internal-2')
  const waiting = await person({ approved: false })
  await assert.rejects(orgs.createNamed({ person: waiting.id, name: 'Nope' }), /waitlist/)
})
