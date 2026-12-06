import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { guardProxy } from '../../../src/server/platform/cloud-proxy.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { sameOrigin } from '../../../src/server/platform/live-service.ts'
import { sha } from '../../../src/server/platform/secrets.ts'

const SECRET = 'machine-secret-for-tests'
const forwarded = { host: 'box-123.boat.internal', 'x-forwarded-host': 'acme.cloud.openhut.dev', 'x-forwarded-proto': 'https', origin: 'https://acme.cloud.openhut.dev' }

const appWith = (expected: string | undefined, exposed = false) => {
  const app = Fastify({ trustProxy: (_address: string, hop: number) => hop === 0 })
  answerErrors(app)
  guardProxy(app, () => ({ expected, exposed }))
  app.get('/api/whoami', async (req) => ({ host: req.host, protocol: req.protocol, same: sameOrigin(req) }))
  app.get('/health', async () => ({ ok: true }))
  app.get('/api/computers/link', async () => ({ ok: true }))
  return app
}

test('behind the Cloud proxy, only requests with the machine secret get in (health only from inside the box), and they see the organization\'s address', async () => {
  const app = appWith(sha(SECRET).toUpperCase())
  const ok = await app.inject({ url: '/api/whoami', headers: { ...forwarded, 'x-openhut-proxy': SECRET } })
  assert.deepEqual(ok.json(), { host: 'acme.cloud.openhut.dev', protocol: 'https', same: true })
  assert.equal((await app.inject({ url: '/api/whoami', headers: forwarded })).statusCode, 403)
  assert.equal((await app.inject({ url: '/api/whoami', headers: { ...forwarded, 'x-openhut-proxy': 'guess' } })).statusCode, 403)
  assert.equal((await app.inject({ url: '/nothing-here', headers: { host: 'box-123.boat.internal' } })).statusCode, 403)
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200)
  assert.equal((await app.inject({ url: '/health', remoteAddress: '10.0.4.7' })).statusCode, 403)
  assert.equal((await app.inject({ url: '/api/health', remoteAddress: '10.0.4.7', headers: { 'x-openhut-proxy': SECRET } })).statusCode, 404)
  assert.equal((await app.inject({ url: '/api/whoami', remoteAddress: '10.0.4.7', headers: { connection: 'upgrade', upgrade: 'websocket' } })).statusCode, 403)
  assert.equal((await app.inject({ url: '/api/computers/link?x=1' })).statusCode, 200)
  const elsewhere = await app.inject({ url: '/api/whoami', headers: { ...forwarded, origin: 'https://evil.example.com', 'x-openhut-proxy': SECRET } })
  assert.equal(elsewhere.json().same, false)
  await app.close()
})

test('without the Cloud secret nothing is guarded and the origin is checked against the host as before', async () => {
  const app = appWith(undefined)
  const res = await app.inject({ url: '/api/whoami', headers: { host: 'agents.example.com', origin: 'https://agents.example.com' } })
  assert.deepEqual([res.statusCode, res.json().same], [200, true])
  assert.equal((await app.inject({ url: '/api/whoami', headers: { host: 'agents.example.com', origin: 'https://other.example.com' } })).json().same, false)
  await app.close()
})

test('a box published beyond this computer answers only from inside it until its proxy secret arrives', async () => {
  const app = appWith(undefined, true)
  assert.equal((await app.inject({ url: '/api/whoami', remoteAddress: '10.0.4.7', headers: forwarded })).statusCode, 403)
  assert.equal((await app.inject({ url: '/health', remoteAddress: '10.0.4.7' })).statusCode, 403)
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200)
  assert.equal((await app.inject({ url: '/api/computers/link', remoteAddress: '172.18.0.3' })).statusCode, 200)
  await app.close()
})
