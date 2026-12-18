import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import Fastify from 'fastify'
import websocket from '@fastify/websocket'
import { WebSocket, WebSocketServer } from 'ws'
import { validatorCompiler } from 'fastify-type-provider-zod'

process.env.OPENHUT_FAKE_AGENTS = 'true'
const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { seal } = await import('../../../src/server/platform/secrets.ts')
const { computerRoutes } = await import('../../../src/plugins/computer/routes.ts')
const { addPeople } = await import('../../server/people.ts')

const KEY = { authorization: 'Bearer test-key' }
const heard: Record<string, unknown>[] = []
const agentd = createServer((sock) => {
  sock.setEncoding('utf8').on('data', (chunk: string) => {
    for (const line of chunk.split('\n').filter(Boolean)) {
      const request = JSON.parse(line)
      heard.push(request)
      if (request.cmd === 'computer-events' && request.id === 'ag_compends') sock.end('{"type":"url","url":"https://a.test/"}\n')
      else if (request.cmd === 'computer-events') sock.write('{"type":"url","url":"https://a.test/"}\n')
      if (request.cmd === 'computer-pause') sock.end(JSON.stringify({ paused: request.on }))
      if (request.cmd === 'resume') sock.end(JSON.stringify({ resumed: true }))
      if (request.cmd === 'exec') sock.end(JSON.stringify({ output: '', code: 0, timedOut: false }))
    }
  })
}).listen(process.env.AGENTD_SOCK)
agentd.unref()
const vnc = new WebSocketServer({ port: 6080, host: '127.0.0.1' })
vnc.on('connection', (ws) => {
  ws.send(Buffer.from('RFB 003.008\n'))
  ws.on('message', (data: Buffer) => ws.send(Buffer.concat([Buffer.from('echo:'), data])))
})

await migrate()
await addPeople({ id: 'usr_compown', email: 'owner@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_computon', name: 'Scout', owner_id: 'usr_compown', instructions: '# Scout', model: 'sonnet', net: 21, channel_key: seal('k'.repeat(32)), web_browser: true }).execute()
await db.insertInto('agent').values({ id: 'ag_compends', name: 'Boaty', owner_id: 'usr_compown', instructions: '# Boaty', model: 'sonnet', net: 23, channel_key: seal('k'.repeat(32)), web_browser: true }).execute()
await db.insertInto('agent').values({ id: 'ag_computof', name: 'Ops', owner_id: 'usr_compown', instructions: '# Ops', model: 'sonnet', net: 22, channel_key: seal('k'.repeat(32)) }).execute()

const app = Fastify()
app.setValidatorCompiler(validatorCompiler)
await app.register(websocket)
await app.register(computerRoutes, { prefix: '/api/agents' })
await app.listen({ port: 0, host: '127.0.0.1' })
const base = `ws://127.0.0.1:${(app.server.address() as { port: number }).port}/api/agents`
test.after(() => { vnc.close(); void app.close() })

test('the computer is refused without the key, from another site, and while the agent\'s browser is off', async () => {
  assert.deepEqual(await closed(await app.injectWS('/api/agents/ag_computon/computer')), { code: 4401, reason: 'Sign in first.' })
  assert.equal((await closed(await app.injectWS('/api/agents/ag_computon/computer/screen', { headers: { ...KEY, origin: 'https://evil.example' } }))).code, 4403)
  assert.deepEqual(await closed(await app.injectWS('/api/agents/ag_computof/computer/screen', { headers: KEY })), { code: 4409, reason: 'Turn on Browser for Ops first.' })
})

test('events come down from agentd, and Take over pauses the agent until the viewer hands back', async () => {
  const lines: Record<string, unknown>[] = []
  const ws = await app.injectWS('/api/agents/ag_computon/computer', { headers: KEY }, { onInit: (open) => open.on('message', (data) => lines.push(JSON.parse(String(data)))) })
  await until(() => lines.length >= 2, () => JSON.stringify({ lines, heard }))
  assert.deepEqual(lines.slice(0, 2), [{ type: 'hold', held: false, mine: false }, { type: 'url', url: 'https://a.test/' }])
  ws.send('{"type":"hold","held":true}')
  await until(() => lines.some((line) => line.held === true))
  assert.deepEqual(lines.at(-1), { type: 'hold', held: true, mine: true })
  ws.send('{"type":"hold","held":false}')
  await until(() => heard.filter((line) => line.cmd === 'computer-pause').length === 2)
  assert.deepEqual(heard.filter((line) => line.cmd === 'computer-pause').map((line) => line.on), [true, false])
  ws.terminate()
})

test('when the box ends its event stream the server opens it again, and the person keeps control', async () => {
  const lines: Record<string, unknown>[] = []
  let closedWith: number | undefined
  const ws = await app.injectWS('/api/agents/ag_compends/computer', { headers: KEY }, { onInit: (open) => open.on('message', (data) => lines.push(JSON.parse(String(data)))).on('close', (code) => { closedWith = code }) })
  await until(() => lines.length > 0)
  ws.send('{"type":"hold","held":true}')
  await until(() => lines.some((line) => line.held === true))
  await until(() => heard.filter((line) => line.cmd === 'computer-events' && line.id === 'ag_compends').length >= 2)
  assert.equal(closedWith, undefined)
  assert.equal(heard.filter((line) => line.cmd === 'computer-pause' && line.id === 'ag_compends' && line.on === false).length, 0)
  ws.terminate()
})

test('the screen relays the VNC bytes both ways, untouched', async () => {
  const ws = new WebSocket(`${base}/ag_computon/computer/screen`, { headers: KEY })
  const [hello] = await once(ws, 'message')
  assert.equal(String(hello), 'RFB 003.008\n')
  ws.send(Buffer.from([0, 1, 2, 255]))
  const [echo] = await once(ws, 'message') as [Buffer]
  assert.deepEqual([...echo], [...Buffer.from('echo:'), 0, 1, 2, 255])
  ws.close()
  assert.ok(heard.some((line) => line.cmd === 'exec' && line.command === 'agent-browser --screen'), 'opening the screen starts the desktop')
})

test('running out of credits closes only the affected team’s open screens', async () => {
  const { emit } = await import('../../../src/server/platform/events.ts')
  const { orgScope } = await import('../../../src/server/platform/org-scope.ts')
  const ws = new WebSocket(`${base}/ag_computon/computer/screen`, { headers: KEY })
  await once(ws, 'message')
  const out = () => emit({ name: 'credits.out', target: { type: 'credits', id: 'credits' } })
  orgScope.run('org_elsewhere', out)
  ws.send(Buffer.from('hello'))
  assert.equal(String((await once(ws, 'message'))[0]), 'echo:hello')
  const ended = closed(ws)
  out()
  assert.equal((await ended).code, 4402)
})

async function closed(ws: WebSocket) {
  const [code, reason] = await once(ws, 'close')
  return { code, reason: String(reason) }
}

async function until(done: () => boolean, why = () => "") {
  for (let tries = 0; tries < 100 && !done(); tries++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(done(), why())
}
