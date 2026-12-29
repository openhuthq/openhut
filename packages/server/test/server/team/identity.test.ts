import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import Fastify from 'fastify'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { listenLocally, passFor, who } from '../../../src/server/team/identity.ts'

await migrate()
const app = Fastify()
answerErrors(app)
app.get('/caller', async (req) => who(req))
app.post('/caller', async (req) => who(req))
await app.listen({ port: 0, host: '127.0.0.1' })
const local = await listenLocally({ server: app.server, path: `${config.dataDir}/identity.sock` })
const port = (app.server.address() as AddressInfo).port
test.after(async () => { local.close(); await app.close() })

const get = (options: { socketPath?: string; port?: number; key?: string }) => new Promise<{ status: number; body: { email?: string; role?: string } }>((resolve, reject) => {
  request({ path: '/caller', host: '127.0.0.1', ...options.socketPath ? { socketPath: options.socketPath } : { port: options.port }, headers: options.key ? { authorization: `Bearer ${options.key}` } : {} }, (res) => {
    let raw = ''
    res.on('data', (chunk) => { raw += chunk }).on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(raw) }))
  }).on('error', reject).end()
})

test('the local socket is for the server\'s own commands: it isn\'t a sign-in, and only its user can open it', async () => {
  assert.equal((await get({ socketPath: `${config.dataDir}/identity.sock` })).status, 401)
  assert.equal(statSync(`${config.dataDir}/identity.sock`).mode & 0o777, 0o600)
})

test('over TCP without a session, only the dev key (npm run dev and the tests) gets in, as the owner', async () => {
  const reply = await get({ port, key: 'test-key' })
  assert.deepEqual([reply.status, reply.body.role], [200, 'owner'])
  assert.equal((await get({ port, key: 'wrong-key' })).status, 401)
  assert.equal((await get({ port })).status, 401)
})

test('a pass lets one person’s upload in without cookies: only that address, only a POST, and not once they left', async () => {
  const actor = (await app.inject({ url: '/caller', headers: { authorization: 'Bearer test-key' } })).json<{ id: string; email: string; role: 'owner' }>()
  const pass = await passFor({ actor, path: '/caller?name=a.png' })
  const send = async (given: { url: string; pass?: string; method?: 'GET' | 'POST' }) => app.inject({ method: given.method ?? 'POST', url: given.url, headers: { 'x-openhut-pass': given.pass ?? pass } })
  const allowed = await send({ url: '/caller?name=a.png' })
  assert.deepEqual([allowed.statusCode, allowed.json<{ id: string }>().id], [200, actor.id])
  assert.equal((await send({ url: '/caller?name=b.png' })).statusCode, 401)
  assert.equal((await send({ url: '/caller?name=a.png', method: 'GET' })).statusCode, 401)
  assert.equal((await send({ url: '/caller?name=a.png', pass: 'made-up' })).statusCode, 401)
  await db.updateTable('member').set({ removed_at: new Date() }).where('id', '=', actor.id).execute()
  assert.equal((await send({ url: '/caller?name=a.png' })).statusCode, 401)
})
