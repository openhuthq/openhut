import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, test } from 'node:test'
import { boat } from '../src/boat.ts'
import { config } from '../src/config.ts'
import { install } from '../src/install.ts'

const urls: string[] = []
const proxyHeaders: (string | undefined)[] = []
const server = createServer((req, res) => {
  urls.push(req.url!)
  proxyHeaders.push(req.headers['x-openhut-proxy'] as string | undefined)
  if (req.url!.startsWith('/api/idle')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"idle":true,"nextRoutineAt":null}')
  if (req.url!.startsWith('/api/cloud/')) return void res.writeHead(req.url === '/api/cloud/update' ? 202 : 204, { 'content-type': 'application/json' }).end(req.url === '/api/cloud/update' ? '{"status":"started"}' : '')
  if (req.url!.startsWith('/api/health')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true,"version":"0.6.2","build":"0.6.1093"}')
  res.writeHead(200, { 'content-type': 'application/json' }).end('{"snapshots":[{"name":"dev-acme-202612060300","createdAt":"2026-12-06T03:00:00Z","status":"ready"}]}')
}).listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
after(() => server.close())

test('saved snapshots are listed with namePrefix, the only prefix Boat accepts', async () => {
  Object.assign(config, { boatApi: base, boatKey: 'test' })
  const list = await boat.saved('dev-acme-')
  assert.equal(urls.at(-1), '/saved-snapshots?namePrefix=dev-acme-')
  assert.equal(list[0]!.status, 'ready')
})

test('an install’s release is its build number, not its app version', async () => {
  assert.deepEqual(await install.health({ url: base, secret: 's', token: null }), { ok: true, version: '0.6.1093' })
})

test('every call to an install carries the machine secret, health included', async () => {
  const target = { url: base, secret: 'machine-secret', token: 'admin' }
  const from = proxyHeaders.length
  await install.health(target)
  await install.idle(target)
  await install.bootstrap(target, { bootstrap: 'b', adminToken: 'a', openrouterKey: 'k', openrouterLabel: 'l' })
  await install.secrets(target, { adminToken: 'a2' })
  await install.flush(target)
  await install.update(target, { version: 'v' })
  assert.deepEqual(urls.slice(from), ['/api/health', '/api/idle', '/api/cloud/bootstrap', '/api/cloud/secrets', '/api/cloud/flush', '/api/cloud/update'])
  assert.deepEqual(proxyHeaders.slice(from), Array(6).fill('machine-secret'))
})
