import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeContext, type Model } from '@earendil-works/pi-ai'
import { codexStreams } from '../../src/loop/codex-api.ts'

const model: Model<string> = {
  id: 'gpt-6.2-sol', name: 'Codex', api: 'openai-codex-responses', provider: 'openhut-test',
  baseUrl: 'https://gateway.invalid/u/codex', input: ['text'], reasoning: false,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100000, maxTokens: 1000,
}
const context = normalizeContext({ messages: [{ role: 'user', content: 'Hello', timestamp: 1 }] })
const apiKey = `test.${Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'test' } })).toString('base64url')}.test`
const streams = codexStreams('test')

test('Codex distinguishes quota, plan access and throttling without leaking the response', async (t) => {
  const request = t.mock.method(globalThis, 'fetch')
  for (const [status, error, expected] of [
    [429, { code: 'usage_limit_reached', plan_type: 'plus', resets_at: Date.now() / 1000 + 600 }, /ChatGPT usage limit \(plus plan\).*~10 min/],
    [403, { type: 'usage_not_included' }, /not included in your ChatGPT plan/],
    [429, { code: 'rate_limit_exceeded' }, /rate limit/i],
    [429, { code: null, type: 'RATE_LIMIT_EXCEEDED' }, /rate limit/i],
    [429, { code: 'unknown' }, /HTTP 429/],
    [400, { message: 'Invalid model' }, /Invalid model/],
  ] as const) {
    request.mock.mockImplementation(async () => Response.json({ error, private: 'secret' }, { status }))
    for (const method of ['stream', 'streamSimple'] as const) {
      const result = await streams[method](model, context, { apiKey, maxRetries: 0 }).result()
      assert.match(result.errorMessage ?? '', expected)
      assert.doesNotMatch(result.errorMessage ?? '', /secret/)
    }
  }
})

test('a non-JSON 429 is safe in the streamed event and the final result', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('private proxy response', { status: 429 }))
  const stream = streams.stream(model, context, { apiKey, maxRetries: 0 })
  let last
  for await (const event of stream) last = event
  assert.equal(last?.type, 'error')
  assert.match(last.error.errorMessage ?? '', /HTTP 429/)
  assert.doesNotMatch(last.error.errorMessage ?? '', /private/)
  assert.deepEqual(await stream.result(), last.error)
})

test('a retry keeps the original HTTP response and reports only the final failure', async (t) => {
  const statuses: number[] = []
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { message: 'Invalid model' } }, { status: 400 }))
  request.mock.mockImplementationOnce(async () => Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429, headers: { 'retry-after-ms': '1' } }))
  const result = await streams.streamSimple(model, context, { apiKey, maxRetries: 1, onResponse: ({ status }) => { statuses.push(status) } }).result()
  assert.deepEqual(statuses, [429, 400])
  assert.match(result.errorMessage ?? '', /Invalid model/)
})

test('a network error on retry is not mistaken for the earlier limit', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Gateway disconnected') })
  request.mock.mockImplementationOnce(async () => Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429, headers: { 'retry-after-ms': '1' } }))
  const result = await streams.stream(model, context, { apiKey, maxRetries: 1 }).result()
  assert.match(result.errorMessage ?? '', /Gateway disconnected/)
})
