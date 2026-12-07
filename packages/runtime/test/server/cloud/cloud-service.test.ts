import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'

const calls: { path: string; auth?: string; body: unknown }[] = []
let usage = 1.5
let refusal = { retry: false, balance: 0 }
const plane = createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    const reply = (value: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (req.url === '/api/v1/key') return reply({ data: { usage } })
    if (req.url === '/api/v1/models') return reply({ data: [{ id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet' }] })
    calls.push({ path: req.url ?? '', auth: req.headers.authorization, body: body ? JSON.parse(body) : undefined })
    if (req.url === '/api/installs/refused') return reply(refusal)
    res.writeHead(204).end()
  })
})
plane.listen(0, '127.0.0.1')
await once(plane, 'listening')
const base = `http://127.0.0.1:${(plane.address() as AddressInfo).port}`
const BOOTSTRAP = 'bootstrap-secret-for-tests-0123456789'
process.env.CLOUD_URL = base
process.env.OPENHUT_OPENROUTER_API = `${base}/api`
process.env.CLOUD_BOOTSTRAP_SHA256 = createHash('sha256').update(BOOTSTRAP).digest('hex')

const Fastify = (await import('fastify')).default
const { serializerCompiler, validatorCompiler } = await import('fastify-type-provider-zod')
const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { answerErrors } = await import('../../../src/server/platform/http-error.ts')
const { emit } = await import('../../../src/server/platform/events.ts')
const { settings } = await import('../../../src/server/platform/settings.ts')
const { providerService } = await import('../../../src/server/models/provider-service.ts')
const { cloudController, exportController } = await import('../../../src/server/cloud/cloud-controller.ts')
const { cloudService } = await import('../../../src/server/cloud/cloud-service.ts')

await migrate()
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(cloudController, { prefix: '/api/cloud' })
await app.register(exportController, { prefix: '/api/export' })
await app.ready()
test.after(() => { app.close(); plane.close() })

const TOKEN = 'oha_admin-token-from-the-control-plane'
const bearer = (token = TOKEN) => ({ authorization: `Bearer ${token}` })
const boot = (bootstrap: string) => app.inject({ method: 'POST', url: '/api/cloud/bootstrap', payload: { bootstrap, adminToken: TOKEN, openrouterKey: 'sk-or-first-key-123', openrouterLabel: 'OpenHut credits' } })

test('bootstrap takes the right secret exactly once, then the admin token guards the rest', async () => {
  assert.equal((await boot('a-wrong-bootstrap-secret-0123456789')).statusCode, 403)
  assert.equal((await boot(BOOTSTRAP)).statusCode, 204)
  assert.equal(settings.adminToken(), TOKEN)
  assert.equal(settings.providerKey('openrouter'), 'sk-or-first-key-123')
  assert.equal(providerService.credits('openrouter'), true)
  assert.equal((await boot(BOOTSTRAP)).statusCode, 403)
  assert.equal((await app.inject({ method: 'POST', url: '/api/cloud/flush' })).statusCode, 401)
  assert.equal((await app.inject({ method: 'POST', url: '/api/cloud/flush', headers: bearer() })).statusCode, 204)
  assert.equal((await app.inject({ method: 'GET', url: '/api/export' })).statusCode, 401)
  assert.equal((await app.inject({ method: 'GET', url: '/api/export', headers: bearer('oha_not-the-admin-token-0123456789') })).statusCode, 401)
  assert.equal((await app.inject({ method: 'GET', url: '/api/export', headers: bearer('test-key') })).statusCode, 200)
})

test('secrets rotate: the new admin token works and the old one stops', async () => {
  const NEXT = 'oha_the-next-admin-token-0123456789'
  assert.equal((await app.inject({ method: 'PUT', url: '/api/cloud/secrets', headers: bearer(), payload: { adminToken: NEXT, openrouterKey: 'sk-or-second-key-456' } })).statusCode, 204)
  assert.equal(settings.providerKey('openrouter'), 'sk-or-second-key-456')
  assert.equal((await app.inject({ method: 'POST', url: '/api/cloud/flush', headers: bearer() })).statusCode, 401)
  assert.equal((await app.inject({ method: 'POST', url: '/api/cloud/flush', headers: bearer(NEXT) })).statusCode, 204)
  const exported = await app.inject({ method: 'GET', url: '/api/export', headers: bearer(NEXT) })
  assert.deepEqual([exported.statusCode, exported.headers['content-type'], exported.rawPayload.subarray(0, 2).toString('hex')], [200, 'application/gzip', '1f8b'])
  const update = await app.inject({ method: 'POST', url: '/api/cloud/update', headers: bearer(NEXT), payload: { version: 'dev' } })
  assert.deepEqual([update.statusCode, update.json().status], [202, 'current'])
  await settings.setAdminToken(TOKEN)
})

test('the Cloud sets up OpenHut\'s GitHub App and Google client, and sign-ins come back through the Cloud\'s one callback with the org in the state', async () => {
  const githubApp = { id: 7, slug: 'openhut', name: 'OpenHut', owner: 'openhuthq', ownerType: 'Organization', ownerAvatar: 'https://avatars.example/o', pem: 'pem-for-tests', botId: 9 }
  const googleClient = { id: 'client.apps.googleusercontent.com', secret: 'google-secret-for-tests' }
  assert.equal((await app.inject({ method: 'PUT', url: '/api/cloud/secrets', headers: bearer(), payload: { githubApp, googleClient } })).statusCode, 204)
  assert.deepEqual([settings.githubApp()?.slug, settings.googleClient()?.id], ['openhut', googleClient.id])
  const { broker } = await import('../../../src/plugins/broker/broker.ts')
  assert.equal(broker.redirectUrl(), `${base}/oauth/callback`)
  await settings.setAddress(`${base}/acme`)
  assert.match(broker.newState(), /^acme\.[\w-]{32}$/)
  await (await import('../../../src/server/platform/address.ts')).clearAddress()
  await settings.setGithubApp(null)
})

test('each turn reports the agent and what it spent on credits; a refused key asks the control plane', async () => {
  cloudService.start()
  await new Promise((resolve) => setTimeout(resolve, 50))
  usage = 1.75
  calls.length = 0
  emit({ name: 'agent.turn_ended', target: { type: 'agent', id: 'ag_cloudops', name: 'Ops' } })
  for (let tries = 0; tries < 50 && !calls.length; tries++) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(calls, [{ path: '/api/installs/turns', auth: `Bearer ${TOKEN}`, body: { agent: { id: 'ag_cloudops', name: 'Ops' }, usd: 0.25 } }])
  const out: unknown[] = []
  const { listen } = await import('../../../src/server/platform/events.ts')
  listen((event) => { if (event.name === 'credits.out') out.push({ target: event.target, ...event.properties }) })
  assert.deepEqual(await cloudService.refused(), { retry: false, balance: 0 })
  assert.deepEqual(out, [{ target: { type: 'credits', id: 'openrouter' }, balance: 0 }])
  refusal = { retry: true, balance: 3 }
  assert.deepEqual(await cloudService.refused(), { retry: true, balance: 3 })
  assert.equal(out.length, 1)
  calls.length = 0
  cloudService.observe({ provider: 'openai', status: 402 })
  cloudService.observe({ provider: 'openrouter', status: 400 })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(calls.length, 0)
  cloudService.observe({ provider: 'openrouter', status: 402 })
  for (let tries = 0; tries < 50 && !calls.length; tries++) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(calls.map((call) => call.path), ['/api/installs/refused'])
})
