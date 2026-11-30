import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'

const GOOD = 'sk-ant-api03-good-key'
const fake = createServer((req, res) => {
  const ok = req.url === '/v1/models' && req.headers['x-api-key'] === GOOD && req.headers['anthropic-version'] === '2023-06-01'
  res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(ok ? { data: [] } : { error: { message: 'invalid x-api-key' } }))
})
fake.listen(0, '127.0.0.1')
await once(fake, 'listening')
after(() => fake.close())
const { config } = await import('../../../../src/server/platform/config.ts')
Object.assign(config, { anthropicApi: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` })
const { migrate } = await import('../../../../src/server/platform/db.ts')
await migrate()
const { settings } = await import('../../../../src/server/platform/settings.ts')
const { providers } = await import('../../../../src/server/models/providers/index.ts')
const { providerService } = await import('../../../../src/server/models/provider-service.ts')
const { upstreams } = await import('../../../../src/server/gateway/broker.ts')

const actor = { id: 'usr_claudekey', email: 'owner@example.com', role: 'owner' as const }
const claude = providers.claude

test('Claude Code reaches the broker with only the agent token, never a model key', () => {
  assert.deepEqual(claude.harnessEnv({ gateway: 'http://gw:8081', token: 'agent-token' }), { ANTHROPIC_BASE_URL: 'http://gw:8081/u/claudecode', ANTHROPIC_AUTH_TOKEN: 'agent-token' })
  assert.equal(upstreams.get('claudecode'), claude.harnessUpstream)
})

test('a claude.ai sign-in alone does not make Claude Code available, and the harness route refuses it', async () => {
  await settings.setSeatToken('sk-ant-oat01-seat')
  assert.equal(claude.apiKeyConnected(), false)
  await assert.rejects(claude.harnessUpstream.credential({} as never, {}, '/v1/messages'), /needs an Anthropic API key/)
})

test('a wrong Anthropic key is a 400 on apiKey and saves nothing', async () => {
  await assert.rejects(providerService.update({ actor, id: 'claude', patch: { apiKey: 'sk-ant-api03-wrong' } }), (err: unknown) => err instanceof Error && /Anthropic refused that key/.test(err.message) && 'param' in err && err.param === 'apiKey')
  assert.equal(claude.apiKeyConnected(), false)
})

test('a good Anthropic key makes Claude Code available, and the broker sends it as x-api-key without OAuth betas', async () => {
  const provider = await providerService.update({ actor, id: 'claude', patch: { apiKey: GOOD } })
  assert.equal(provider.keyHint, 'sk-an…-key')
  assert.equal(JSON.stringify(provider).includes(GOOD), false)
  assert.equal(claude.apiKeyConnected(), true)
  const secret = await claude.harnessUpstream.credential({} as never, {}, '/v1/messages')
  const out = { path: '/v1/messages', headers: new Headers({ 'anthropic-beta': 'oauth-2025-04-20, claude-code-20250219' }) }
  claude.harnessUpstream.apply({ out, secret })
  assert.equal(out.headers.get('x-api-key'), GOOD)
  assert.equal(out.headers.get('authorization'), null)
  assert.equal(out.headers.get('anthropic-beta'), 'claude-code-20250219')
  assert.equal(claude.harnessUpstream.allow({ method: 'POST', path: '/v1/messages' }), true)
  assert.equal(claude.harnessUpstream.allow({ method: 'POST', path: '/v1/files' }), false)
})

test('Hermes keeps using the claude.ai sign-in when there is one', async () => {
  const secret = await claude.upstream.credential({} as never, {}, '/v1/messages')
  const out = { path: '/v1/messages', headers: new Headers() }
  claude.upstream.apply({ out, secret })
  assert.equal(out.headers.get('authorization'), 'Bearer sk-ant-oat01-seat')
})

test('disconnecting Claude forgets the key too', async () => {
  await providerService.disconnect({ actor, id: 'claude' })
  assert.equal(claude.apiKeyConnected(), false)
  assert.equal(settings.seatToken(), '')
})
