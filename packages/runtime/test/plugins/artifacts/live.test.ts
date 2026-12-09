import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import '../../../src/server/gateway/gateway-server.ts'
import { livePreviews } from '../../../src/plugins/artifacts/live.ts'
import { artifactService } from '../../../src/plugins/artifacts/service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { config } from '../../../src/server/platform/config.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople([{ id: 'usr_liveown', email: 'live@example.com', role: 'member', removed_at: null }])
await db.insertInto('agent').values({ id: 'ag_liveone', name: 'Web', owner_id: 'usr_liveown', shared: false, instructions: '#', model: 'sonnet', net: 130, channel_key: seal('k'.repeat(48)), awake: true }).execute()
config.fakeAgents = true

let seen: IncomingHttpHeaders = {}
const dev = createServer((req, res) => {
  seen = req.headers
  if (req.url?.endsWith('/down')) return void res.writeHead(502, { 'content-type': 'text/plain' }).end('502 Bad Gateway')
  res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'openhut_session=stolen; Path=/', 'x-frame-options': 'DENY' }).end(`dev ${req.url}`)
})
dev.on('upgrade', (req, socket) => {
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
  socket.on('data', (data: Buffer) => socket.write(`echo ${req.url} ${data.toString()}`))
})
const server = livePreviews.attach(createServer((req, res) => { if (!livePreviews.serve(req, res)) res.writeHead(418).end() }))
await Promise.all([dev, server].map((each) => new Promise((done) => each.listen(0, '127.0.0.1', () => done(undefined)))))
const devPort = (dev.address() as AddressInfo).port
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
test.after(() => { dev.close(); server.close() })

const site = await artifactService.publish({ agentId: 'ag_liveone', createdBy: 'usr_liveown', files: [{ path: 'index.html', text: '<title>Site</title>' }] })

test('a live artifact proxies its dev server without the person\'s cookies, sandboxed, and ends when files are published', async () => {
  await assert.rejects(artifactService.goLive({ agentId: 'ag_liveone', artifact: site.id, port: config.port }), /belongs to OpenHut/)
  const { path } = await artifactService.goLive({ agentId: 'ag_liveone', artifact: site.id, port: devPort })
  assert.match(path, /^\/live\/[\w-]{32}\/$/)
  assert.equal((await fetch(`${base}/elsewhere`)).status, 418)
  assert.equal((await fetch(`${base}/live/${'x'.repeat(32)}/`)).status, 404)

  const res = await fetch(`${base}${path}src/main.ts?t=1`, { headers: { cookie: 'openhut_session=mine', authorization: 'Bearer mine', origin: 'null' } })
  assert.equal(await res.text(), `dev ${path}src/main.ts?t=1`)
  assert.equal(seen.cookie, undefined)
  assert.equal(seen.authorization, undefined)
  assert.equal(seen.origin, undefined)
  assert.equal(seen.host, `localhost:${devPort}`)
  assert.equal(res.headers.get('set-cookie'), null)
  assert.equal(res.headers.get('x-frame-options'), null)
  assert.equal(res.headers.get('access-control-allow-origin'), '*')
  assert.match(res.headers.get('content-security-policy') ?? '', /^sandbox allow-scripts/)

  const echoed = await new Promise<string>((done, fail) => {
    const socket = connect(Number(new URL(base).port), '127.0.0.1', () => socket.write(`GET ${path}?token=t HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nCookie: openhut_session=mine\r\n\r\n`))
    let got = ''
    socket.on('data', (data: Buffer) => {
      got += data.toString()
      if (got.includes('\r\n\r\n') && !got.includes('echo')) socket.write('ping')
      if (got.includes('echo')) { socket.destroy(); done(got) }
    })
    socket.on('error', fail)
  })
  assert.match(echoed, /^HTTP\/1.1 101/)
  assert.match(echoed, new RegExp(`echo ${path.replace(/[/]/g, '\\/')}\\?token=t ping$`))

  const down = await fetch(`${base}${path}down`, { headers: { accept: 'text/html' } })
  assert.equal(down.status, 200)
  assert.match(await down.text(), /Waiting for the dev server on port \d+\. This page retries by itself/)
  assert.equal((await fetch(`${base}${path}down`)).status, 502)

  await db.updateTable('agent').set({ awake: false }).where('id', '=', 'ag_liveone').execute()
  assert.equal((await fetch(`${base}${path}`)).status, 409)
  await db.updateTable('agent').set({ awake: true }).where('id', '=', 'ag_liveone').execute()

  await artifactService.publish({ agentId: 'ag_liveone', createdBy: 'usr_liveown', artifact: site.id, files: [{ path: 'index.html', text: '<title>Built</title>' }] })
  assert.equal((await fetch(`${base}${path}`)).status, 404)
  const again = await artifactService.goLive({ agentId: 'ag_liveone', artifact: site.id, port: devPort })
  assert.equal(again.path, path)
})

test('keeping awake for an hour moves the agent\'s last activity ahead, and a touch never pulls it back', async () => {
  const owner = { id: 'usr_liveown', email: 'live@example.com', role: 'member' as const }
  const held = await artifactService.keepAwake({ actor: owner, id: site.id, awake: '1h' })
  const until = new Date(held.live!.heldUntil!).getTime()
  assert.ok(Math.abs(until - (Date.now() + 60 * 60_000)) < 5_000)
  const { sleep } = await import('../../../src/server/computers/sleep.ts')
  await sleep.touch('ag_liveone')
  const after = await artifactService.view({ actor: owner, id: site.id })
  assert.equal(after.live?.heldUntil, held.live?.heldUntil)
  assert.equal((await artifactService.keepAwake({ actor: owner, id: site.id, awake: 'open' })).live?.heldUntil, null)
})
