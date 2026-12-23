import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AssistantMessageEvent, Model } from '@earendil-works/pi-ai'
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript'
import { antigravityApi, buildEnvelope } from '../../src/loop/antigravity-api.ts'

const model = {
  id: 'gemini-3.1-pro',
  name: 'gemini-3.1-pro',
  api: 'google-antigravity',
  provider: 'openhut-ag_1',
  baseUrl: 'http://127.0.0.1:8081/u/antigravity',
  input: ['text', 'image'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  reasoning: true,
  thinkingLevelMap: { xhigh: 'xhigh' },
  contextWindow: 1_000_000,
  maxTokens: 16_000,
} as unknown as Model<string>

const context = normalizeContext({
  systemPrompt: 'Be helpful.',
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'Hello' }], timestamp: 2 },
  ],
  tools: [
    {
      name: 'read_file',
      description: 'Read a file',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  ],
})

test('buildEnvelope wraps Gemini request with Antigravity metadata and Claude tool schema compatibility', () => {
  const geminiEnvelope = buildEnvelope({ model, context, options: { thinking: { enabled: true, level: 'HIGH' } } })
  assert.equal(geminiEnvelope.model, 'gemini-3.1-pro')
  assert.equal(geminiEnvelope.userAgent, 'antigravity')
  assert.equal(geminiEnvelope.requestType, 'agent')
  const geminiReq = geminiEnvelope.request as {
    generationConfig?: { thinkingConfig?: { includeThoughts?: boolean; thinkingLevel?: string } }
    tools?: Array<{ functionDeclarations: Array<Record<string, unknown>> }>
  }
  assert.deepEqual(geminiReq.generationConfig?.thinkingConfig, { includeThoughts: true, thinkingLevel: 'HIGH' })
  assert.ok(geminiReq.tools?.[0]?.functionDeclarations[0]?.parametersJsonSchema)

  const claudeModel = { ...model, id: 'claude-sonnet-4-6', name: 'claude-sonnet-4-6' } as unknown as Model<string>
  const claudeEnvelope = buildEnvelope({ model: claudeModel, context })
  const claudeReq = claudeEnvelope.request as {
    tools?: Array<{ functionDeclarations: Array<Record<string, unknown>> }>
  }
  assert.ok(claudeReq.tools?.[0]?.functionDeclarations[0]?.parameters)
})

test('antigravityApi streams thinking, text, tool calls and usage from v1internal SSE chunks', async () => {
  const chunks = [
    { response: { responseId: 'resp_1', candidates: [{ content: { role: 'model', parts: [{ text: 'Thinking...', thought: true, thoughtSignature: 'c2lnMQ==' }] } }] } },
    { response: { candidates: [{ content: { role: 'model', parts: [{ text: 'Hello there' }] } }] } },
    { response: { candidates: [{ content: { role: 'model', parts: [{ functionCall: { id: 'call_1', name: 'read_file', args: { path: 'README.md' } }, thoughtSignature: 'c2lnMg==' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 10, thoughtsTokenCount: 5, totalTokenCount: 40 } } },
  ]
  const sseBody = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')
  let capturedAuth = ''
  let capturedUrl = ''
  const fakeFetch: typeof globalThis.fetch = async (url, init) => {
    capturedUrl = String(url)
    capturedAuth = new Headers(init?.headers).get('authorization') ?? ''
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(sseBody))
        controller.close()
      },
    })
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }

  const api = antigravityApi({ token: 'ag_tok_123', fetch: fakeFetch })
  const stream = api.streamSimple(model, context, { reasoning: 'high' })
  const events: AssistantMessageEvent[] = []
  for await (const event of stream) events.push(event)

  assert.equal(capturedUrl, 'http://127.0.0.1:8081/u/antigravity/v1internal:streamGenerateContent?alt=sse')
  assert.equal(capturedAuth, 'Agent ag_tok_123')
  const done = events.find((event) => event.type === 'done')
  assert.ok(done && done.type === 'done')
  assert.equal(done.reason, 'toolUse')
  assert.equal(done.message.responseId, 'resp_1')
  assert.equal(done.message.usage.input, 25)
  assert.equal(done.message.usage.output, 15)
  assert.equal(done.message.usage.totalTokens, 40)
  assert.equal(done.message.content.length, 3)
  assert.equal(done.message.content[0]?.type, 'thinking')
  assert.equal(done.message.content[1]?.type, 'text')
  assert.equal(done.message.content[2]?.type, 'toolCall')
})
