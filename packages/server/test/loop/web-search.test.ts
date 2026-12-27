import { zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeContext, type Model } from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { codexStreams } from '../../src/loop/codex-api.ts'
import { searchTool, withWebSearch } from '../../src/loop/web-search.ts'
import type { Slot } from '../../src/plugins/models/model-slots.ts'

const model: Model<string> = {
  id: 'gpt-6.2-sol', name: 'Test', api: 'openai-completions', provider: 'openhut-test',
  baseUrl: 'https://gateway.invalid/v1', input: ['text'], reasoning: false,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100000, maxTokens: 1000,
}
const messages = [{ role: 'user' as const, content: 'Look up the announcement', timestamp: 1 }]
const context = normalizeContext({ messages, tools: [{ name: 'terminal', description: 'Run a command', parameters: { type: 'object', properties: {} } }] })
const key = `test.${Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'test' } })).toString('base64url')}.test`
const search = (provider: Slot['provider'], id = model.id) => searchTool({ provider, model: id, contextLength: null })

test('unknown endpoints and unsupported OpenAI models keep their original adapters', () => {
  const streams = openAICompletionsApi()
  for (const tool of [search('compatible'), search('antigravity'), search('openai', 'gpt-4.1-nano'), search('openai', 'gpt-5-search-api'), search('openai', 'custom')]) {
    assert.equal(withWebSearch(streams, tool), streams)
  }
})

test('real Pi adapters add one hosted tool alongside the bot tools and leave tool-free calls alone', async t => {
  const bodies: { tools?: { type?: string }[]; text?: { verbosity: string }; marker?: boolean }[] = []
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    bodies.push(JSON.parse(init.body instanceof Uint8Array ? zstdDecompressSync(init.body).toString() : String(init.body)))
    return Response.json({ error: { message: 'Invalid model' } }, { status: 400 })
  })
  for (const [provider, api, streams, type, apiKey] of [
    ['codex', 'openai-codex-responses', codexStreams('test'), 'web_search', key],
    ['claude', 'anthropic-messages', anthropicMessagesApi(), 'web_search_20250305', 'sk-ant-oat01-test'],
    ['openai', 'openai-responses', openAIResponsesApi(), 'web_search', 'test'],
    ['openrouter', 'openai-completions', openAICompletionsApi(), 'openrouter:web_search', 'test'],
  ] as const) {
    const client = withWebSearch(streams, search(provider))
    for (const method of ['stream', 'streamSimple'] as const) {
      bodies.length = 0
      const options = { apiKey, maxRetries: 0, onPayload: (body: unknown) => ({ ...body as object, marker: true }) }
      await client[method]({ ...model, api }, context, options).result()
      await client[method]({ ...model, api }, normalizeContext({ messages }), options).result()
      assert.equal(bodies.length, 2, provider)
      assert.equal(bodies[0].marker, true)
      assert.equal(bodies[0].tools?.length, 2)
      assert.equal(bodies[0].tools?.[1].type, type)
      assert.equal(bodies[1].tools?.length ?? 0, 0)
      if (provider === 'codex') assert.equal(bodies[0].text?.verbosity, 'medium')
    }
  }
})

const reply = (delta: object) => new Response('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
const router = withWebSearch(openAICompletionsApi(), search('openrouter'))

test('a search rejection retries once without the extra tool', async t => {
  const sizes: number[] = []
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    sizes.push(JSON.parse(String(init.body)).tools.length)
    return sizes.length === 1 ? Response.json({ error: { message: 'web_search unavailable' } }, { status: 403 }) : reply({ content: 'OK' })
  })
  const result = await router.streamSimple(model, context, { apiKey: 'test', maxRetries: 0 }).result()
  assert.deepEqual(sizes, [2, 1])
  assert.equal(result.stopReason, 'stop')
})

test('provider citations survive streaming without duplicating links or accepting unsafe URLs', async t => {
  const annotations = ['https://example.org/a', 'https://example.org/a', 'https://example.org/b', 'javascript:bad'].map(url => ({ type: 'url_citation', url_citation: { url } }))
  t.mock.method(globalThis, 'fetch', async () => reply({ content: 'See https://example.org/b', annotations }))
  const result = await router.stream(model, context, { apiKey: 'test' }).result()
  assert.equal(result.content.map(part => part.type === 'text' && part.text).join(''), 'See https://example.org/b\n\n[Source 1](<https://example.org/a>)')
})

function sse(events: { type: string }[]) {
  return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
}

test('Codex streams a hosted search and an annotated answer without invoking a local tool', async t => {
  const item = { type: 'message', id: 'msg_1', role: 'assistant', content: [{ type: 'output_text', text: 'Verified' }] }
  const events = [
    { type: 'response.created', response: { id: 'resp_1' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'web_search_call', id: 'ws_1' } },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'web_search_call', id: 'ws_1', status: 'completed' } },
    { type: 'response.output_item.added', output_index: 1, item: { ...item, content: [] } },
    { type: 'response.output_text.delta', output_index: 1, delta: 'Verified' },
    { type: 'response.output_text.annotation.added', output_index: 1, annotation: { type: 'url_citation', url: 'https://example.org/news' } },
    { type: 'response.output_item.done', output_index: 1, item },
    { type: 'response.completed', response: { id: 'resp_1', status: 'completed', output: [item] } },
  ]
  t.mock.method(globalThis, 'fetch', async () => sse(events))
  const client = withWebSearch(codexStreams('test'), search('codex'))
  const result = await client.streamSimple({ ...model, api: 'openai-codex-responses' }, context, { apiKey: key }).result()
  assert.equal(result.stopReason, 'stop', result.errorMessage ?? 'expected a completed answer')
  assert.deepEqual(result.content.map(part => part.type === 'text' && part.text), ['Verified', '\n\n[Source 1](<https://example.org/news>)'])
})

test('Claude server search results stay on the provider and citations reach the answer', async t => {
  const events = [
    { type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: 1, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', name: 'web_search', id: 'srv_1' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srv_1' } },
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Verified' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'citations_delta', citation: { type: 'web_search_result_location', url: 'https://example.org/news' } } },
    { type: 'content_block_stop', index: 2 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } },
    { type: 'message_stop' },
  ]
  t.mock.method(globalThis, 'fetch', async () => sse(events))
  const client = withWebSearch(anthropicMessagesApi(), search('claude'))
  const result = await client.streamSimple({ ...model, id: 'claude-opus-5-6', api: 'anthropic-messages' }, context, { apiKey: 'sk-ant-oat01-test' }).result()
  assert.equal(result.stopReason, 'stop', result.errorMessage ?? 'expected a completed answer')
  assert.deepEqual(result.content.map(part => part.type === 'text' && part.text), ['Verified', '\n\n[Source 1](<https://example.org/news>)'])
})

test('an existing search tool stays intact and is never removed by fallback', async t => {
  const tools = [{ type: 'openrouter:web_search', parameters: { max_results: 2 } }]
  const received: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    received.push(JSON.parse(String(init.body)).tools)
    return Response.json({ error: { message: 'web_search unavailable' } }, { status: 400 })
  })
  const result = await router.stream(model, context, { apiKey: 'test', onPayload: () => ({ tools }) }).result()
  assert.equal(result.stopReason, 'error')
  assert.deepEqual(received, [tools])
})
