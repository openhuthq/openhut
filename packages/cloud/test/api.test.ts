import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { person, release, useFakes } from './kit.ts'
import { buildApp } from '../src/app.ts'
import { signIn } from '../src/auth.ts'
import { config } from '../src/config.ts'
import { db } from '../src/db.ts'
import { machineOf } from '../src/machines.ts'
import { normalSlug, orgs, suggestedName } from '../src/orgs.ts'

const fakes = useFakes()
await release('v2')
const app = await buildApp()
after(() => app.close())

const origin = config.url
async function session({ email, name = null, approved = true }: { email?: string; name?: string | null; approved?: boolean } = {}) {
  const who = await person({ approved })
  if (email) await db.updateTable('person').set({ email, name }).where('id', '=', who.id).execute()
  return { who, cookie: `oh_cloud=${await signIn({ email: email ?? who.email, name, sub: null })}` }
}

test('the suggested name comes from a work domain, else the given name', () => {
  assert.equal(suggestedName({ email: 'mo@acme.com', name: 'Mo A' }), 'Acme')
  assert.equal(suggestedName({ email: 'mo@eng.acme.io', name: null }), 'Acme')
  assert.equal(suggestedName({ email: 'jo@acme.co.uk', name: null }), 'Acme')
  assert.equal(suggestedName({ email: 'sam.lee@gmail.com', name: 'Sam Lee' }), 'Sam’s team')
  assert.equal(suggestedName({ email: 'sam.lee@outlook.com', name: null }), 'Sam’s team')
  assert.equal(normalSlug('  Ünïcode  Café, Inc. '), 'unicode-cafe-inc')
  assert.equal(normalSlug('Sam’s team'), 'sam-s-team')
})

test('GET /api/me gives the account, its organizations and a free suggested address', async () => {
  assert.equal((await app.inject({ url: '/api/me' })).statusCode, 401)
  const taken = await person()
  await orgs.create({ person: taken.id, slug: 'globex', name: 'Globex' })
  const { cookie } = await session({ email: 'hank@globex.com', name: 'Hank Scorpio' })
  const me = (await app.inject({ url: '/api/me', headers: { cookie } })).json()
  assert.deepEqual([me.email, me.approved, me.balance, me.orgs], ['hank@globex.com', true, 5, []])
  assert.deepEqual(me.suggestion, { name: 'Globex', slug: 'globex-2' })
  const free = await session({ email: 'ann@gmail.com', name: 'Ann Perkins' })
  assert.deepEqual((await app.inject({ url: '/api/me', headers: { cookie: free.cookie } })).json().suggestion, { name: 'Ann’s team', slug: 'ann-s-team' })
})

test('GET /api/slugs/:slug normalises and says why an address is not available', async () => {
  const owner = await person()
  await orgs.create({ person: owner.id, slug: 'initech', name: 'Initech' })
  const check = async (slug: string) => (await app.inject({ url: `/api/slugs/${encodeURIComponent(slug)}` })).json()
  assert.deepEqual(await check('Brand New Co'), { slug: 'brand-new-co', available: true })
  assert.deepEqual(await check('Initech'), { slug: 'initech', available: false, reason: 'taken' })
  assert.deepEqual(await check('billing'), { slug: 'billing', available: false, reason: 'reserved' })
  assert.deepEqual(await check('ab'), { slug: 'ab', available: false, reason: 'invalid' })
})

test('POST /api/orgs makes an organization from a normalised address, or answers a coded error', async () => {
  const { cookie } = await session()
  const post = (body: unknown, headers: Record<string, string> = { origin }) => app.inject({ method: 'POST', url: '/api/orgs', headers: { cookie, ...headers }, payload: body as object })
  assert.equal((await post({ name: 'Vandelay', slug: 'vandelay-x' }, { origin: 'https://evil.example' })).statusCode, 403)
  const made = await post({ name: 'Vandelay Industries', slug: 'Vandelay Industries!' })
  assert.deepEqual([made.statusCode, made.json()], [201, { slug: 'vandelay-industries' }])
  const again = await post({ name: 'Vandelay', slug: 'vandelay-industries' })
  assert.deepEqual([again.statusCode, again.json().error.code], [409, 'taken'])
  assert.equal((await post({ name: 'Billing', slug: 'billing' })).json().error.code, 'reserved')
  assert.equal((await post({ name: 'x', slug: 'x' })).json().error.code, 'invalid')
  assert.deepEqual((await post({ name: 'Kramerica' })).json(), { slug: 'kramerica' })
  await post({ name: 'Third' })
  assert.equal((await post({ name: 'Fourth' })).json().error.code, 'limit')
  const waiting = await session({ approved: false })
  const refused = await app.inject({ method: 'POST', url: '/api/orgs', headers: { cookie: waiting.cookie, origin }, payload: { name: 'Nope' } })
  assert.deepEqual([refused.statusCode, refused.json().error.code], [403, 'waitlist'])
})

test('making an organization answers at once and starts its computer in the background', async () => {
  const { cookie } = await session()
  const made = await app.inject({ method: 'POST', url: '/api/orgs', headers: { cookie, origin }, payload: { name: 'Quick Co' } })
  assert.deepEqual([made.statusCode, made.json()], [201, { slug: 'quick-co' }])
  const org = (await orgs.bySlug('quick-co'))!
  for (let tries = 0; !(await machineOf(org.id))?.box_id && tries < 50; tries++) await new Promise((done) => setTimeout(done, 10))
  assert.ok((await machineOf(org.id))?.box_id)
  assert.deepEqual((await app.inject({ url: '/api/me', headers: { cookie } })).json().orgs, [{ slug: 'quick-co', name: 'Quick Co', state: 'starting' }])
})

test('GET /api/billing gives the balance and this month by organization', async () => {
  const { who, cookie } = await session()
  const slug = (await app.inject({ method: 'POST', url: '/api/orgs', headers: { cookie, origin }, payload: { name: 'Billed' } })).json().slug
  const org = (await orgs.bySlug(slug))!
  await db.insertInto('ledger').values({ person_id: who.id, org_id: org.id, kind: 'ai', micros: 1_250_000, note: null, by: 'sync', idem: null }).execute()
  const billing = (await app.inject({ url: '/api/billing', headers: { cookie } })).json()
  assert.deepEqual(billing, { balance: 5 - 0.05 - 1.25, total: 1.3, byOrg: [{ slug, name: 'Billed', usd: 1.3 }] })
})

test('the cloud screens are served at their routes once the app build is there; without it the old pages stay', async () => {
  const before = await app.inject({ url: '/new' })
  assert.deepEqual([before.statusCode, before.headers.location], [302, '/'])
  const dir = mkdtempSync(join(tmpdir(), 'cloud-app-'))
  mkdirSync(join(dir, 'cloud'))
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'cloud', 'index.html'), '<!doctype html><title>cloud</title>')
  writeFileSync(join(dir, 'assets', 'cloud-1.js'), 'console.log(1)')
  const old = config.appDir
  config.appDir = dir
  const withApp = await buildApp()
  config.appDir = old
  for (const url of ['/', '/new', '/billing']) assert.match((await withApp.inject({ url })).body, /<title>cloud/, url)
  const asset = await withApp.inject({ url: '/assets/cloud-1.js' })
  assert.deepEqual([asset.statusCode, asset.headers['content-type']], [200, 'text/javascript'])
  assert.equal((await withApp.inject({ url: '/assets/..%2f..%2f..%2fetc%2fpasswd' })).statusCode, 404)
  assert.equal((await withApp.inject({ url: '/api/health' })).json().ok, true)
  await withApp.close()
})

test('the Cloud\'s one OAuth callback sends a sign-in back to the org named in its state', async () => {
  const owner = await person()
  await orgs.create({ person: owner.id, slug: 'callback-co', name: 'Callback Co' })
  const back = await app.inject({ url: '/oauth/callback?state=callback-co.abc123&code=xyz' })
  assert.deepEqual([back.statusCode, back.headers.location], [302, '/callback-co/api/connection-authorizations/callback?state=callback-co.abc123&code=xyz'])
  assert.equal((await app.inject({ url: '/oauth/callback?state=nobody.abc&code=xyz' })).statusCode, 400)
})
