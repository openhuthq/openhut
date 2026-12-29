import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { defaultModel } from '../../../src/server/bots/bot-service.ts'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'

const hits: string[] = []
let openaiModels: { id: string; created: number }[] = []
const fake = createServer((req, res) => {
  hits.push(`${req.method} ${req.url}`)
  const ok = req.headers.authorization === 'Bearer sk-good-key-1234'
  const reply = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (req.url === '/openrouter/api/v1/key') return reply(ok ? 200 : 401, ok ? { data: {} } : { error: { message: 'no' } })
  if (req.url === '/openrouter/api/v1/models') {
    return reply(200, { data: [
      { id: 'anthropic/claude-opus-5.6', name: 'Anthropic: Claude Opus 5.6', created: 30, context_length: 500000, pricing: { prompt: '0.000015', completion: '0.000075' }, architecture: { output_modalities: ['text'] } },
      { id: 'anthropic/claude-sonnet-5.5', name: 'Anthropic: Claude Sonnet 5.5', created: 10, context_length: 1000000, pricing: { prompt: '0.0000001', completion: '0.0000005' } },
      { id: 'black-forest/flux', name: 'Flux', created: 31, architecture: { output_modalities: ['image'] } },
      { id: 'openrouter/auto', name: 'Auto', created: 20, context_length: 2000000, pricing: { prompt: '-1', completion: '-1' } },
    ] })
  }
  if (req.url === '/openai/v1/models') return ok ? reply(200, { data: openaiModels }) : reply(401, { error: { message: 'bad' } })
  if (req.url === '/compatible/v1/models') return reply(503, {})
  reply(404, {})
})
fake.listen(0, '127.0.0.1')
await once(fake, 'listening')
const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`
const { config } = await import('../../../src/server/platform/config.ts')
Object.assign(config, { openaiApi: `${base}/openai`, openrouterApi: `${base}/openrouter/api`, codexApi: `${base}/codex` })
await (await import('../../../src/server/platform/settings.ts')).settings.setProviderBaseUrl('compatible', `${base}/compatible/v1`)
after(() => fake.close())

const { migrate } = await import('../../../src/server/platform/db.ts')
const { settings } = await import('../../../src/server/platform/settings.ts')
const { providerService } = await import('../../../src/plugins/models/provider-service.ts')
await migrate()

const actor = { id: 'usr_provider1', email: 'owner@example.com', role: 'owner' as const }
const GOOD = 'sk-good-key-1234'
const many = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `gpt-${index}`, created: index }))

test('a good key connects, lists only chat models, switches on the eight newest and is never sent back', async () => {
  openaiModels = [...many(12), { id: 'dall-e-3', created: 99 }, { id: 'text-embedding-3-small', created: 98 }, { id: 'whisper-1', created: 97 }]
  const provider = await providerService.update({ actor, id: 'openai', patch: { apiKey: GOOD } })
  assert.equal(provider.connected, true)
  assert.equal(provider.keyHint, 'sk-go…1234')
  assert.equal(provider.models.length, 12)
  assert.deepEqual(provider.models.filter((model) => model.on).map((model) => model.id).sort(), ['gpt-10', 'gpt-11', 'gpt-4', 'gpt-5', 'gpt-6', 'gpt-7', 'gpt-8', 'gpt-9'])
  assert.equal(JSON.stringify(provider).includes(GOOD), false)
  assert.equal(settings.providerKey('openai'), GOOD)
})

test('a refused key is a 400 on apiKey and saves nothing', async () => {
  await assert.rejects(providerService.update({ actor, id: 'compatible', patch: { apiKey: 'sk-bad-key-12345' } }), /OpenAI-compatible couldn't list its models/)
  await assert.rejects(providerService.update({ actor, id: 'openrouter', patch: { apiKey: 'sk-bad-key-12345' } }), (err: unknown) => err instanceof Error && /OpenRouter refused that key/.test(err.message) && 'param' in err && err.param === 'apiKey')
  hits.length = 0
  await assert.rejects(providerService.update({ actor, id: 'openrouter', patch: { apiKey: 'sk-ant-api03-not-for-openrouter' } }), /That's a Claude API key\. Use one from openrouter\.ai\/keys, or choose Claude/)
  assert.deepEqual(hits, [])
  assert.equal(providerService.get({ id: 'openrouter' }).connected, false)
  assert.equal(settings.providerKey('openrouter'), '')
  assert.equal(providerService.get({ id: 'compatible' }).connected, false)
})

test('an address nobody answers at, or without a model list, is named as the problem', async () => {
  const saved = settings.providerBaseUrl('compatible')
  await assert.rejects(providerService.update({ actor, id: 'compatible', patch: { baseUrl: 'http://127.0.0.1:1/v1', apiKey: GOOD } }), (err: unknown) => err instanceof Error && /Nothing answered at that address/.test(err.message) && 'param' in err && err.param === 'baseUrl')
  await assert.rejects(providerService.update({ actor, id: 'compatible', patch: { baseUrl: `${base}/compatible`, apiKey: GOOD } }), (err: unknown) => err instanceof Error && /That address has no model list/.test(err.message) && 'param' in err && err.param === 'baseUrl')
  await settings.setProviderBaseUrl('compatible', saved)
})

test('OpenRouter: the key is checked first, image models are left out, names lose the lab prefix, prices are dollars per million tokens and only the hand-picked models start on', async () => {
  hits.length = 0
  const provider = await providerService.update({ actor, id: 'openrouter', patch: { apiKey: GOOD } })
  assert.deepEqual(hits, ['GET /openrouter/api/v1/key', 'GET /openrouter/api/v1/models'])
  const opus = provider.models.find((model) => model.id === 'anthropic/claude-opus-5.6')
  assert.deepEqual([opus?.name, opus?.contextLength, opus?.inputPrice, opus?.outputPrice, opus?.tier], ['Claude Opus 5.6', 500000, 15, 75, 'big'])
  assert.equal(provider.models.some((model) => model.id === 'black-forest/flux'), false)
  assert.equal(provider.models.find((model) => model.id === 'openrouter/auto')?.inputPrice, null)
  assert.deepEqual(provider.models.filter((model) => model.on).map((model) => model.id), ['anthropic/claude-opus-5.6', 'anthropic/claude-sonnet-5.5'])
})

test('switching models keeps to the list, and only a connected provider can be switched', async () => {
  const off = await providerService.update({ actor, id: 'openai', patch: { models: [{ id: 'gpt-11', on: false }, { id: 'gpt-0', on: true }] } })
  assert.deepEqual([off.models.find((model) => model.id === 'gpt-11')?.on, off.models.find((model) => model.id === 'gpt-0')?.on], [false, true])
  await assert.rejects(providerService.update({ actor, id: 'openai', patch: { models: [{ id: 'gpt-404', on: true }] } }), /isn't in the list/)
  await assert.rejects(providerService.update({ actor, id: 'compatible', patch: { models: [{ id: 'grok', on: true }] } }), /isn't connected/)
})

test('a refresh keeps the switches, adds new models switched off and drops the ones that are gone', async () => {
  openaiModels = [...many(11), { id: 'gpt-new', created: 100 }]
  const refreshed = await providerService.refresh({ id: 'openai' })
  assert.deepEqual(refreshed.models.map((model) => model.id).sort(), [...many(11).map((model) => model.id), 'gpt-new'].sort())
  assert.equal(refreshed.models.find((model) => model.id === 'gpt-new')?.on, false)
  assert.equal(refreshed.models.find((model) => model.id === 'gpt-0')?.on, true)
  assert.equal(refreshed.models.find((model) => model.id === 'gpt-11'), undefined)
})

test('a bot may be given only a model that is connected, listed and switched on', () => {
  providerService.requireUsable({ key: 'openai:gpt-0', param: 'model' })
  assert.throws(() => providerService.requireUsable({ key: 'openai:gpt-3', param: 'model' }), /switched off/)
  assert.throws(() => providerService.requireUsable({ key: 'openai:nope', param: 'model' }), /doesn't list nope/)
  assert.throws(() => providerService.requireUsable({ key: 'compatible:grok-5', param: 'model' }), /isn't connected on this computer/)
  assert.throws(() => providerService.requireUsable({ key: 'nonsense', param: 'model' }), /provider:model/)
})

test('an admin picks the default model for new bots; it must be usable, and a switched-off one falls back', async () => {
  await assert.rejects(providerService.setDefault({ actor, model: 'openai:gpt-3' }), /switched off/)
  await providerService.setDefault({ actor, model: 'openai:gpt-0' })
  assert.equal(defaultModel(), 'openai:gpt-0')
  assert.equal(providerService.get({ id: 'openai' }).models.find((model) => model.id === 'gpt-0')?.default, true)
  await providerService.update({ actor, id: 'openai', patch: { models: [{ id: 'gpt-0', on: false }] } })
  assert.notEqual(defaultModel(), 'openai:gpt-0')
  await providerService.update({ actor, id: 'openai', patch: { models: [{ id: 'gpt-0', on: true }] } })
  await providerService.setDefault({ actor, model: null })
  assert.notEqual(defaultModel(), 'openai:gpt-0')
})

test('Claude and Codex are not keys; Codex is connected by signing in, and disconnecting forgets its tokens and its list', async () => {
  await assert.rejects(providerService.update({ actor, id: 'claude', patch: { apiKey: GOOD } }), /signs in with an account/)
  await settings.setCodexTokens({ accessToken: 'a', refreshToken: 'r' })
  assert.equal(providerService.get({ id: 'codex' }).connected, true)
  assert.deepEqual(providerService.get({ id: 'codex' }).models.map((model) => [model.id, model.on]), [['gpt-6.3-astra', true], ['gpt-6.2-sol', true], ['gpt-6.2-astra', true], ['gpt-6.1-terra', true], ['gpt-6.1-sol', true], ['gpt-6-astra', true], ['gpt-6-sol', true], ['gpt-6-luna', true], ['gpt-5.6-luna', true]])
  const gone = await providerService.disconnect({ actor, id: 'codex' })
  assert.deepEqual([gone.connected, gone.models, settings.codexTokens()], [false, [], undefined])
})

test('ChatGPT\'s list comes from code over a saved copy: a new model shows up on, a switched-off one stays off, and nothing asks ChatGPT', async () => {
  await settings.setCodexTokens({ accessToken: 'a', refreshToken: 'r' })
  const saved = (id: string, on: boolean) => ({ id, name: id, tier: 'big' as const, note: null, contextLength: null, inputPrice: null, outputPrice: null, on })
  await settings.setCatalog('codex', { at: '2026-12-08T00:00:00.000Z', models: [saved('gpt-6.2-sol', true), saved('gpt-6-luna', false)] })
  hits.length = 0
  const read = () => providerService.get({ id: 'codex' }).models.map((model) => [model.id, model.on])
  assert.deepEqual(read().slice(0, 2), [['gpt-6.3-astra', true], ['gpt-6.2-sol', true]])
  assert.deepEqual(read().find(([id]) => id === 'gpt-6-luna'), ['gpt-6-luna', false])
  await providerService.refresh({ id: 'codex' })
  assert.deepEqual(read().slice(0, 2), [['gpt-6.3-astra', true], ['gpt-6.2-sol', true]])
  assert.deepEqual(read().find(([id]) => id === 'gpt-6-luna'), ['gpt-6-luna', false])
  assert.deepEqual(hits, [])
  await providerService.disconnect({ actor, id: 'codex' })
})

test('disconnecting a key forgets it', async () => {
  const gone = await providerService.disconnect({ actor, id: 'openai' })
  assert.deepEqual([gone.connected, gone.keyHint, gone.models, settings.providerKey('openai')], [false, null, [], ''])
})

test('Antigravity is a subscription: exposes only Gemini 4 Neon, Carbon and Hydrogen over any saved copy, switches models and forgets them on sign out', async () => {
  await assert.rejects(providerService.update({ actor, id: 'antigravity', patch: { apiKey: GOOD } }), /signs in with an account/)
  await providerService.signedIn({
    id: 'antigravity',
    secret: { accessToken: 'ya29.test', refreshToken: '1//test', expiry: new Date(Date.now() + 3600_000).toISOString(), rawToken: '{}', projectId: 'proj-1', at: new Date().toISOString() },
  })
  const saved = (id: string, on: boolean) => ({ id, name: id, tier: 'big' as const, note: null, contextLength: null, inputPrice: null, outputPrice: null, on })
  await settings.setCatalog('antigravity', {
    at: new Date().toISOString(),
    models: [saved('gemini-3-flash', true), saved('claude-opus-5-5-paygo-disabled', true), saved('gemini-4-hydrogen', false)],
  })
  const connected = providerService.get({ id: 'antigravity' })
  assert.equal(connected.connected, true)
  assert.equal(connected.kind, 'subscription')
  assert.deepEqual(connected.models.map((model) => [model.id, model.on]), [['gemini-4-neon', true], ['gemini-4-carbon', true], ['gemini-4-hydrogen', false]])
  const switched = await providerService.update({ actor, id: 'antigravity', patch: { models: [{ id: 'gemini-4-neon', on: false }] } })
  assert.deepEqual(switched.models.map((model) => [model.id, model.on]), [['gemini-4-neon', false], ['gemini-4-carbon', true], ['gemini-4-hydrogen', false]])
  await providerService.refresh({ id: 'antigravity' })
  assert.deepEqual(providerService.get({ id: 'antigravity' }).models.map((model) => [model.id, model.on]), [['gemini-4-neon', false], ['gemini-4-carbon', true], ['gemini-4-hydrogen', false]])
  const gone = await providerService.disconnect({ actor, id: 'antigravity' })
  assert.deepEqual([gone.connected, gone.models, settings.antigravityTokens()], [false, [], undefined])
})
