import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import Fastify from 'fastify'
import websocket from '@fastify/websocket'
import { WebSocket } from 'ws'
import { validatorCompiler } from 'fastify-type-provider-zod'

process.env.OPENHUT_FAKE_SANDBOX = 'true'
process.env.OPENHUT_FAKE_AGENTS = 'true'
const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { seal } = await import('../../../src/server/platform/secrets.ts')
const { computerRoutes } = await import('../../../src/plugins/computer/routes.ts')
const { computerService } = await import('../../../src/plugins/computer/service.ts')
const { addPeople } = await import('../../server/people.ts')

const KEY = { authorization: 'Bearer test-key' }

await migrate()
await addPeople({ id: 'usr_compown', email: 'owner@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_computon', name: 'Scout', owner_id: 'usr_compown', instructions: '# Scout', model: 'sonnet', net: 21, channel_key: seal('k'.repeat(32)), web_browser: true }).execute()
await db.insertInto('agent').values({ id: 'ag_computof', name: 'Ops', owner_id: 'usr_compown', instructions: '# Ops', model: 'sonnet', net: 22, channel_key: seal('k'.repeat(32)) }).execute()

const app = Fastify()
app.setValidatorCompiler(validatorCompiler)
await app.register(websocket)
await app.register(computerRoutes, { prefix: '/api/bots' })
await app.listen({ port: 0, host: '127.0.0.1' })
const base = `ws://127.0.0.1:${(app.server.address() as { port: number }).port}/api/bots`
test.after(() => { void computerService.close('ag_computon'); void app.close() })

test('the computer is refused without the key, from another site, and while the bot\'s browser is off', async () => {
  assert.deepEqual(await closed(await app.injectWS('/api/bots/ag_computon/computer')), { code: 4401, reason: 'Sign in first.' })
  assert.equal((await closed(await app.injectWS('/api/bots/ag_computon/computer', { headers: { ...KEY, origin: 'https://evil.example' } }))).code, 4403)
  assert.deepEqual(await closed(await app.injectWS('/api/bots/ag_computof/computer', { headers: KEY })), { code: 4409, reason: 'Turn on Browser for Ops first.' })
})

test('opening with open=1 starts a browser session, sends live url, and Take over blocks bot browser calls until hand back', async () => {
  const lines: Record<string, unknown>[] = []
  const ws = await app.injectWS('/api/bots/ag_computon/computer?open=1', { headers: KEY }, { onInit: (open) => open.on('message', (data) => lines.push(JSON.parse(String(data)))) })
  await until(() => lines.some((line) => line.type === 'live'))
  assert.equal(lines[0]?.type, 'hold')
  assert.match(String(lines.find((line) => line.type === 'live')?.url), /interactive=false/)

  const row = await db.selectFrom('agent').select('browser_profile_id').where('id', '=', 'ag_computon').executeTakeFirstOrThrow()
  assert.equal(row.browser_profile_id, 'prof_ag_computon')

  ws.send('{"type":"hold","held":true}')
  await until(() => lines.some((line) => line.type === 'live' && String(line.url).includes('interactive=true')))
  const blocked = await computerService.run({ botId: 'ag_computon', args: ['snapshot', '-i'] })
  assert.equal(blocked.isError, true)
  assert.match(blocked.text, /A person is using this browser/)

  ws.send('{"type":"hold","held":false}')
  await until(() => lines.filter((line) => line.type === 'live' && String(line.url).includes('interactive=false')).length >= 2)
  ws.terminate()
  await computerService.close('ag_computon')
})

test('watching without open=1 does not start a browser session, and receives live url when the bot starts browsing', async () => {
  assert.equal(computerService.activeSession('ag_computon'), undefined)
  const lines: Record<string, unknown>[] = []
  const ws = await app.injectWS('/api/bots/ag_computon/computer', { headers: KEY }, { onInit: (open) => open.on('message', (data) => lines.push(JSON.parse(String(data)))) })
  await until(() => lines.length >= 1)
  assert.equal(computerService.activeSession('ag_computon'), undefined)
  void computerService.run({ botId: 'ag_computon', args: ['open', 'https://example.com'] })
  await until(() => lines.some((line) => line.type === 'live') && lines.some((line) => line.type === 'command'))
  assert.match(String(lines.find((line) => line.type === 'live')?.url), /interactive=false/)
  ws.terminate()
  await computerService.close('ag_computon')
})

test('running out of credits closes only the affected team’s open browser viewers', async () => {
  const { emit } = await import('../../../src/server/platform/events.ts')
  const { orgScope } = await import('../../../src/server/platform/org-scope.ts')
  const lines: Record<string, unknown>[] = []
  const ws = new WebSocket(`${base}/ag_computon/computer?open=1`, { headers: KEY })
  ws.on('message', (data) => lines.push(JSON.parse(String(data))))
  await until(() => lines.some((line) => line.type === 'live'))
  const out = () => emit({ name: 'credits.out', target: { type: 'credits', id: 'credits' } })
  orgScope.run('org_elsewhere', out)
  assert.equal(ws.readyState, WebSocket.OPEN)
  const ended = closed(ws)
  out()
  assert.equal((await ended).code, 4402)
})

async function closed(ws: WebSocket) {
  const [code, reason] = await once(ws, 'close')
  return { code, reason: String(reason) }
}

async function until(done: () => boolean, why = () => '') {
  for (let tries = 0; tries < 100 && !done(); tries++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(done(), why())
}
