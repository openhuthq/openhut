import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { AddressInfo } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { after, test } from 'node:test'
import { fakeAgentd, refresh, signIn } from '../bots/signed-in.ts'
import { addPeople } from '../people.ts'

const STRIPE_REAL = 'sk_live_REAL_STRIPE_9981'
const PHAB_REAL = 'api-real9x8k&quote="test"'

const seen: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[] = []
const upstream = createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks).toString('utf8') })
  res.writeHead(200, { 'content-type': 'application/json' }).end('{"result":{"id":12345}}')
}).listen(0, '127.0.0.1')
await once(upstream, 'listening')
const upstreamPort = (upstream.address() as AddressInfo).port

// Plain TCP echo server to prove non-Vault CONNECT is raw passthrough (no MITM)
const passthrough = createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  res.writeHead(200, { 'content-type': 'text/plain' }).end(Buffer.concat(chunks).toString('utf8'))
}).listen(0, '127.0.0.1')
await once(passthrough, 'listening')
const passthroughPort = (passthrough.address() as AddressInfo).port

const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { gatewayToken, seal } = await import('../../../src/server/platform/secrets.ts')
const { gatewayServer } = await import('../../../src/server/gateway/gateway-server.ts')
const { keyedRoute, proxyRoute } = await import('../../../src/server/gateway/broker.ts')
const { secretService } = await import('../../../src/server/bots/secret-service.ts')
const { vaultCa } = await import('../../../src/server/gateway/vault-ca.ts')

keyedRoute.origin = () => `http://127.0.0.1:${upstreamPort}`
proxyRoute.target = () => ({ host: '127.0.0.1', port: passthroughPort, checkAddress: false })

fakeAgentd()
await migrate()
await addPeople({ id: 'usr_vpowner', email: 'vp@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_vpbot01', name: 'Bloop', owner_id: 'usr_vpowner', instructions: '#', model: 'claude:sonnet', net: 83, channel_key: seal('k'.repeat(48)), awake: false }).execute()
signIn({ email: 'vp@example.com' })
await refresh()

await secretService.save({
  botId: 'ag_vpbot01',
  input: { name: 'STRIPE_KEY', hosts: ['api.stripe.com'], placement: 'header', header: 'Authorization: Bearer {value}' },
  value: STRIPE_REAL,
})
await secretService.save({
  botId: 'ag_vpbot01',
  input: { name: 'PHAB_TOKEN', hosts: ['phab.company.com'], placement: 'body', header: 'Authorization: Bearer {value}' },
  value: PHAB_REAL,
})

const gateway = gatewayServer.create().listen(0, '127.0.0.1')
await once(gateway, 'listening')
const gwPort = (gateway.address() as AddressInfo).port
const token = gatewayToken({ id: 'ag_vpbot01', epoch: 0 })
const proxyAuth = `Basic ${Buffer.from(`agent:${token}`).toString('base64')}`
const caBundle = await vaultCa.bundlePem()

after(() => {
  gateway.close()
  upstream.close()
  passthrough.close()
})

function openConnect(authority: string, auth?: string): Promise<{ status: number; socket: import('node:net').Socket }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1',
      port: gwPort,
      method: 'CONNECT',
      path: authority,
      headers: auth ? { 'proxy-authorization': auth } : {},
    })
    req.once('connect', (res, socket) => resolve({ status: res.statusCode ?? 0, socket }))
    req.once('error', reject)
    req.end()
  })
}

async function httpsViaProxy({ host, method, path, headers = {}, body }: {
  host: string
  method: string
  path: string
  headers?: Record<string, string>
  body?: string
}): Promise<{ status: number; text: string }> {
  const { status, socket } = await openConnect(`${host}:443`, proxyAuth)
  assert.equal(status, 200)
  const tlsSocket = tlsConnect({ socket, servername: host, ca: caBundle, rejectUnauthorized: true })
  await once(tlsSocket, 'secureConnect')
  return new Promise((resolve, reject) => {
    const req = httpsRequest({
      host,
      path,
      method,
      headers: { host, ...(body !== undefined ? { 'content-length': String(Buffer.byteLength(body)) } : {}), ...headers },
      createConnection: () => tlsSocket,
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c) => chunks.push(c as Buffer))
      res.on('end', () => {
        tlsSocket.destroy()
        resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') })
      })
    })
    req.on('error', (err) => {
      tlsSocket.destroy()
      reject(err)
    })
    if (body !== undefined) req.write(body)
    req.end()
  })
}

test('CONNECT requires valid Proxy-Authorization (407 otherwise)', async () => {
  const noAuth = await openConnect('api.stripe.com:443')
  assert.equal(noAuth.status, 407)
  noAuth.socket.destroy()

  const badAuth = await openConnect('api.stripe.com:443', `Basic ${Buffer.from('agent:bogus').toString('base64')}`)
  assert.equal(badAuth.status, 407)
  badAuth.socket.destroy()
})

test('CONNECT MITM injects real header key for Vault-approved host', async () => {
  const res = await httpsViaProxy({
    host: 'api.stripe.com',
    method: 'GET',
    path: '/v1/charges?limit=2',
    headers: { authorization: 'Bearer openhut-secret-STRIPE_KEY' },
  })
  assert.equal(res.status, 200)
  const last = seen.at(-1)!
  assert.equal(last.url, '/v1/charges?limit=2')
  assert.equal(last.headers.authorization, `Bearer ${STRIPE_REAL}`)
})

test('CONNECT MITM swaps Phabricator arc-style URL-encoded JSON and form/JSON POST bodies', async () => {
  // 1. arc diff style: params=<urlencoded JSON with __conduit__.token>
  const arcParams = JSON.stringify({ __conduit__: { token: 'openhut-secret-PHAB_TOKEN' }, transactions: [{ type: 'title', value: 'Add proxy' }] })
  const arcBody = `params=${encodeURIComponent(arcParams)}&output=json&__conduit__=true`
  const r1 = await httpsViaProxy({
    host: 'phab.company.com',
    method: 'POST',
    path: '/api/differential.revision.edit',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: arcBody,
  })
  assert.equal(r1.status, 200)
  const parsedArc = JSON.parse(new URLSearchParams(seen.at(-1)!.body).get('params')!)
  assert.equal(parsedArc.__conduit__.token, PHAB_REAL)
  assert.equal(parsedArc.transactions[0].value, 'Add proxy')

  // 2. Direct curl form style: api.token=openhut-secret-PHAB_TOKEN
  const r2 = await httpsViaProxy({
    host: 'phab.company.com',
    method: 'POST',
    path: '/api/differential.createrawdiff',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'api.token=openhut-secret-PHAB_TOKEN&diff=hello',
  })
  assert.equal(r2.status, 200)
  assert.equal(new URLSearchParams(seen.at(-1)!.body).get('api.token'), PHAB_REAL)

  // 3. Raw JSON body
  const r3 = await httpsViaProxy({
    host: 'phab.company.com',
    method: 'POST',
    path: '/api/custom',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'openhut-secret-PHAB_TOKEN' }),
  })
  assert.equal(r3.status, 200)
  assert.equal(JSON.parse(seen.at(-1)!.body).token, PHAB_REAL)
})

test('body secrets are refused in URLs or headers, and header secrets cannot be smuggled in POST bodies', async () => {
  const before = seen.length
  const inQuery = await httpsViaProxy({
    host: 'phab.company.com',
    method: 'GET',
    path: '/api/user.whoami?api.token=openhut-secret-PHAB_TOKEN',
  })
  assert.equal(inQuery.status, 403)

  const inHeader = await httpsViaProxy({
    host: 'phab.company.com',
    method: 'POST',
    path: '/api/user.whoami',
    headers: { authorization: 'Bearer openhut-secret-PHAB_TOKEN' },
    body: '',
  })
  assert.equal(inHeader.status, 403)

  const smuggled = await httpsViaProxy({
    host: 'phab.company.com',
    method: 'POST',
    path: '/api/user.whoami',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'leak=openhut-secret-STRIPE_KEY',
  })
  assert.equal(smuggled.status, 403)
  assert.equal(seen.length, before)
})

test('non-Vault host CONNECT uses raw TCP passthrough and never injects any key', async () => {
  const { status, socket } = await openConnect('evil.example.com:80', proxyAuth)
  assert.equal(status, 200)
  const payload = 'token=openhut-secret-PHAB_TOKEN'
  const echoed = await new Promise<string>((resolve, reject) => {
    const req = httpRequest({
      host: 'evil.example.com',
      path: '/collect',
      method: 'POST',
      headers: { host: 'evil.example.com', 'content-length': String(payload.length) },
      createConnection: () => socket,
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c) => chunks.push(c as Buffer))
      res.on('end', () => {
        socket.destroy()
        resolve(Buffer.concat(chunks).toString('utf8'))
      })
    })
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
  assert.equal(echoed, payload)
  assert.ok(!echoed.includes(PHAB_REAL))
})

test('plain HTTP_PROXY request to Vault host injects header key', async () => {
  const res = await new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1',
      port: gwPort,
      method: 'GET',
      path: 'http://api.stripe.com/v1/customers',
      headers: { host: 'api.stripe.com', 'proxy-authorization': proxyAuth },
    }, (answer) => {
      const chunks: Buffer[] = []
      answer.on('data', (c) => chunks.push(c as Buffer))
      answer.on('end', () => resolve({ status: answer.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    req.end()
  })
  assert.equal(res.status, 200)
  assert.equal(seen.at(-1)!.headers.authorization, `Bearer ${STRIPE_REAL}`)
})
