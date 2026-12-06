import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createSign, generateKeyPairSync } from 'node:crypto'
import type { AddressInfo } from 'node:net'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
const pushed: unknown[] = []
let claims: Record<string, unknown> = {}
const issuer = createServer((req, res) => {
  const reply = (body: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (req.url === '/.well-known/openid-configuration') return reply({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, jwks_uri: `${base}/jwks` })
  if (req.url === '/jwks') return reply({ keys: [jwk] })
  if (req.url === '/token') return reply({ id_token: signed(claims) })
  if (req.url === '/api/installs/members') {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => { pushed.push({ auth: req.headers.authorization, ...JSON.parse(body) }); reply({}) })
    return
  }
  res.writeHead(404).end()
})
issuer.listen(0, '127.0.0.1')
await once(issuer, 'listening')
const base = `http://127.0.0.1:${(issuer.address() as AddressInfo).port}`
process.env.AUTH_ISSUER = base
process.env.CLOUD_URL = base
process.env.UPDATES = 'managed'
process.env.OPENHUT_ADMIN_TOKEN = 'oha_first-token-for-tests-123456'

const Fastify = (await import('fastify')).default
const { serializerCompiler, validatorCompiler } = await import('fastify-type-provider-zod')
const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { answerErrors } = await import('../../../src/server/platform/http-error.ts')
const { issuerSignInController, setupController, meController } = await import('../../../src/server/team/team-controller.ts')
const { machineController, healthController } = await import('../../../src/server/admin/admin-controller.ts')
const { teamService } = await import('../../../src/server/team/team-service.ts')
const { membersPush } = await import('../../../src/server/team/members-push.ts')
const { publicAddress } = await import('../../../src/server/platform/address.ts')

await migrate()
await db.insertInto('person').values([{ id: 'usr_cloudown', email: 'owner@example.com', role: 'owner' }, { id: 'usr_cloudmem', email: 'ana@example.com', role: 'member' }]).execute()
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(setupController, { prefix: '/api/setup' })
await app.register(meController, { prefix: '/api/me' })
await app.register(issuerSignInController, { prefix: '/api/oidc-sign-in' })
await app.register(healthController, { prefix: '/api/health' })
await app.register(machineController, { prefix: '/api' })
await app.ready()
test.after(() => { app.close(); issuer.close() })

function signed(body: Record<string, unknown>): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const data = `${part({ alg: 'RS256', kid: 'k1' })}.${part(body)}`
  return `${data}.${createSign('RSA-SHA256').update(data).sign(privateKey).toString('base64url')}`
}

async function signIn(change: Record<string, unknown> = {}, query = ''): Promise<{ status: number; location: string; cookie: string }> {
  const start = await app.inject({ method: 'GET', url: `/api/oidc-sign-in${query}` })
  const sent = new URL(String(start.headers.location))
  const state = sent.searchParams.get('state') ?? ''
  claims = { iss: base, aud: publicAddress(), exp: Math.floor(Date.now() / 1000) + 300, nonce: sent.searchParams.get('nonce'), email: 'ana@example.com', email_verified: true, ...change }
  const back = await app.inject({ method: 'GET', url: `/api/oidc-sign-in/callback?code=c1&state=${state}`, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } })
  return { status: back.statusCode, location: String(back.headers.location), cookie: [back.headers['set-cookie'] ?? []].flat().find((each) => each.startsWith('openhut_session='))?.split(';')[0] ?? '' }
}

test('the app learns where the control plane is, that updates are managed and that it may sign in through the issuer', async () => {
  const setup = (await app.inject({ method: 'GET', url: '/api/setup' })).json()
  assert.deepEqual([setup.issuerSignIn, setup.cloudUrl, setup.updatesManaged], [true, base, true])
})

test('an invited person signs in through the issuer; a token for another address, a stranger or a forged one gets nobody in', async () => {
  const ok = await signIn()
  assert.equal(ok.location, '/')
  assert.equal((await signIn({}, '?to=%2Fagents%2Fag_x%3Ftab%3Dsetup')).location, '/agents/ag_x?tab=setup')
  for (const to of ['https://evil.example.com/', '//evil.example.com/x', '/\\evil.example.com', 'agents', '/a b']) {
    assert.equal((await app.inject({ method: 'GET', url: `/api/oidc-sign-in?to=${encodeURIComponent(to)}` })).statusCode, 400, to)
  }
  assert.equal((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: ok.cookie } })).json().user.email, 'ana@example.com')
  assert.equal((await signIn({ aud: 'https://other.example.com' })).location, '/login?error=issuer')
  assert.equal((await signIn({ email: 'stranger@example.com' })).location, '/login?error=issuer')
  assert.equal((await signIn({ nonce: 'replayed' })).location, '/login?error=issuer')
  await teamService.deletePerson({ actor: { id: 'usr_cloudown', email: 'owner@example.com', role: 'owner' }, id: 'usr_cloudmem' })
  assert.equal((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: ok.cookie } })).statusCode, 401, 'removing a person ends their sessions')
  assert.equal((await signIn()).location, '/login?error=issuer')
})

test('idle and the provider key need the admin token, which rotates, and the old one stops working', async () => {
  const first = { authorization: 'Bearer oha_first-token-for-tests-123456' }
  assert.equal((await app.inject({ method: 'GET', url: '/api/idle' })).statusCode, 401)
  assert.deepEqual(Object.keys((await app.inject({ method: 'GET', url: '/api/idle', headers: first })).json()).sort(), ['idle', 'nextRoutineAt', 'object'])
  const rotated = await app.inject({ method: 'POST', url: '/api/admin-tokens', headers: first })
  const token = rotated.json().token as string
  assert.match(token, /^oha_/)
  assert.equal((await app.inject({ method: 'GET', url: '/api/idle', headers: first })).statusCode, 401)
  assert.equal((await app.inject({ method: 'GET', url: '/api/idle', headers: { authorization: `Bearer ${token}` } })).statusCode, 200)
  assert.equal((await app.inject({ method: 'POST', url: '/api/admin/provider-key', headers: first, payload: { key: 'sk-or-0123456789' } })).statusCode, 401)
})

test('health answers with a database round trip', async () => {
  const health = (await app.inject({ method: 'GET', url: '/api/health' })).json()
  assert.equal(health.database, true)
})

test('the member list is pushed to the control plane with the admin token', async () => {
  membersPush.soon()
  for (let tries = 0; tries < 50 && !pushed.length; tries++) await new Promise((resolve) => setTimeout(resolve, 20))
  const last = pushed.at(-1) as { auth: string; name: string | null; members: { email: string }[] }
  assert.match(last.auth, /^Bearer oha_/)
  assert.deepEqual(last.members.map((each) => each.email), ['owner@example.com'])
  assert.equal(last.name, null)
})
