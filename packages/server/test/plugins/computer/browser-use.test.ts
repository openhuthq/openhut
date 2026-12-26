import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createBrowserUseBrowsers } from '../../../src/plugins/computer/browser-use.ts'

const requests: { method: string; path: string; key?: string; body: Record<string, unknown> }[] = []
let profileSeq = 0
let browserSeq = 0
let stopReply: Record<string, unknown> = { status: 'stopped', browserCost: '0.003', proxyCost: '0.0012' }

const read = async (req: IncomingMessage) => {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) as Record<string, unknown> : {}
}

const server = createServer((req, res) => void (async () => {
  const body = await read(req)
  const path = (req.url ?? '').split('?')[0]!
  requests.push({ method: req.method ?? '', path, key: req.headers['x-browser-use-api-key'] as string | undefined, body })
  const send = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  if (req.method === 'DELETE' && path === '/api/v4/profiles/prof_1') {
    return send(requests.filter((r) => r.method === 'DELETE').length === 1 ? 409 : 200, {})
  }
  if (req.method === 'POST' && path === '/api/v4/profiles') return send(200, { id: `prof_${++profileSeq}`, name: body.name })
  if (req.method === 'POST' && path === '/api/v4/browsers') {
    const id = `bu_${++browserSeq}`
    return send(200, { id, status: 'active', cdpUrl: `wss://cdp.browser-use.test/${id}`, liveUrl: `https://live.browser-use.com/live?session=${id}` })
  }
  if (req.method === 'PATCH' && path.startsWith('/api/v4/browsers/')) return send(200, { id: path.split('/').at(-1), ...stopReply })
  send(404, { detail: 'not found' })
})())
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
after(() => server.close())

const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v4`

test('Browser Use Cloud creates/reuses profiles, toggles readOnly, and bills exact pass-through cost with $0.06/hr fallback', async () => {
  const cloud = createBrowserUseBrowsers({ baseUrl, apiKey: 'bu_test_key' })

  const s1 = await cloud.open({ botId: 'ag_bu001' })
  assert.equal(s1.profileId, 'prof_1')
  assert.equal(s1.cdpUrl, 'wss://cdp.browser-use.test/bu_1')
  assert.equal(requests[0]?.path, '/api/v4/profiles')
  assert.equal(requests[0]?.key, 'bu_test_key')
  assert.deepEqual(requests[1]?.body, { profileId: 'prof_1' })

  assert.equal(cloud.liveUrl({ session: s1, control: false }), 'https://live.browser-use.com/live?session=bu_1&readOnly=true')
  assert.equal(cloud.liveUrl({ session: s1, control: true }), 'https://live.browser-use.com/live?session=bu_1')

  stopReply = { status: 'stopped', browserCost: '0.003', proxyCost: '0.0012' }
  const closed = await cloud.close({ sessionId: s1.id })
  assert.equal(requests.at(-1)?.method, 'PATCH')
  assert.deepEqual(requests.at(-1)?.body, { action: 'stop' })
  assert.equal(closed.usd, 0.0042)

  const countBefore = requests.length
  const s2 = await cloud.open({ botId: 'ag_bu001', profileId: s1.profileId })
  assert.equal(requests.length, countBefore + 1, 'reusing profileId skips POST /profiles')

  stopReply = { status: 'stopped' }
  const fallback = await cloud.close({ sessionId: s2.id })
  assert.equal(fallback.usd, 0.001)
  await cloud.deleteProfile!('prof_1')
  assert.deepEqual(requests.slice(-2).map(r => [r.method, r.path, r.key]), Array(2).fill(['DELETE', '/api/v4/profiles/prof_1', 'bu_test_key']))
  await cloud.deleteProfile!('already-gone')
})
