import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createSteelBrowsers, steelCastUrl, steelViewHtml } from '../../../src/plugins/computer/steel.ts'

const requests: { method: string; path: string; body: Record<string, unknown> }[] = []
let seq = 0

const read = async (req: IncomingMessage) => {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) as Record<string, unknown> : {}
}

const server = createServer((req, res) => void (async () => {
  const body = await read(req)
  const path = (req.url ?? '').split('?')[0]!
  requests.push({ method: req.method ?? '', path, body })
  const send = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  if (req.method === 'POST' && path === '/v1/sessions') return send(200, { id: `sess_${++seq}`, websocketUrl: 'ws://localhost:3000/', debugUrl: 'http://localhost:3000/v1/sessions/debug' })
  if (req.method === 'POST' && path.endsWith('/release')) return send(200, { success: true })
  if (req.method === 'GET' && path === '/v1/sessions/debug') return res.writeHead(200, { 'content-type': 'text/html' }).end("<script>const baseWsUrl = 'ws://localhost:3000/v1/sessions/cast';</script>")
  send(404, { error: 'not found' })
})())
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
after(() => server.close())

const port = (server.address() as AddressInfo).port
const baseUrl = `http://127.0.0.1:${port}`

test('Self-hosted Steel uses per-bot userDataDir, derives cdpUrl from baseUrl, proxies liveUrl, serializes concurrent opens, and charges $0', async () => {
  const local = createSteelBrowsers({ baseUrl })
  const s1 = await local.open({ botId: 'ag_local01' })
  assert.deepEqual(requests.at(-1)?.body, { userDataDir: '/data/browser-profiles/ag_local01', persist: true })
  assert.equal(s1.cdpUrl, `ws://127.0.0.1:${port}/`)
  assert.equal(local.liveUrl({ session: s1, control: false }), '/api/bots/ag_local01/computer/view?interactive=false')
  assert.equal(local.liveUrl({ session: s1, control: true }), '/api/bots/ag_local01/computer/view?interactive=true')

  const html = await steelViewHtml({ baseUrl, interactive: true })
  assert.match(html, /new URL\('\.\/cast', location\.href\)/)
  assert.equal(steelCastUrl({ baseUrl, query: '?tabInfo=true' }), `ws://127.0.0.1:${port}/v1/sessions/cast?tabInfo=true`)

  let secondOpened = false
  const s2Promise = local.open({ botId: 'ag_local02' }).then((session) => { secondOpened = true; return session })
  await new Promise((done) => setTimeout(done, 30))
  assert.equal(secondOpened, false, 'second bot waits for shared container')

  const cost = await local.close({ sessionId: s1.id })
  assert.equal(cost.usd, 0)
  const s2 = await s2Promise
  assert.equal(secondOpened, true)
  assert.deepEqual(requests.at(-1)?.body, { userDataDir: '/data/browser-profiles/ag_local02', persist: true })
  await local.close({ sessionId: s2.id })
})
