import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { validatorCompiler } from 'fastify-type-provider-zod'
import { settings } from '../../../src/server/platform/settings.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { migrate } from '../../../src/server/platform/db.ts'
import { transcribeController } from '../../../src/server/models/transcribe.ts'

await migrate()

async function app() {
  const server = Fastify()
  answerErrors(server)
  server.setValidatorCompiler(validatorCompiler)
  await server.register(transcribeController, { prefix: '/api/voice' })
  return server
}

const wav = { authorization: 'Bearer test-key', 'content-type': 'audio/wav' }

test('transcribing needs a sign-in, an OpenRouter key and a clip under 10 MB', async () => {
  const server = await app()
  assert.equal((await server.inject({ method: 'POST', url: '/api/voice/transcribe', headers: { 'content-type': 'audio/wav' }, payload: Buffer.alloc(44) })).statusCode, 401)
  const noKey = await server.inject({ method: 'POST', url: '/api/voice/transcribe', headers: wav, payload: Buffer.alloc(44) })
  assert.deepEqual([noKey.statusCode, noKey.json()], [409, { reason: 'no-key' }])
  const big = await server.inject({ method: 'POST', url: '/api/voice/transcribe', headers: wav, payload: Buffer.alloc(10 * 1024 * 1024 + 1) })
  assert.equal(big.statusCode, 413)
})

test('dictation uses the first connected provider that can transcribe, until an admin picks one or turns it off', async () => {
  const server = await app()
  const auth = { authorization: 'Bearer test-key' }
  const read = async () => (await server.inject({ method: 'GET', url: '/api/voice', headers: auth })).json()
  assert.deepEqual(await read(), { object: 'voice', provider: null, choices: [] })
  await settings.setProviderKey('openai', 'sk-test-openai-key')
  await settings.setProviderKey('openrouter', 'sk-or-v1-test-key')
  assert.deepEqual((await read()).provider, 'openrouter')
  assert.deepEqual((await read()).choices.map((choice: { id: string }) => choice.id), ['openrouter', 'openai'])
  const picked = await server.inject({ method: 'PATCH', url: '/api/voice', headers: auth, payload: { provider: 'openai' } })
  assert.deepEqual([picked.statusCode, picked.json().provider], [200, 'openai'])
  assert.equal((await server.inject({ method: 'PATCH', url: '/api/voice', headers: auth, payload: { provider: 'claude' } })).statusCode, 400)
  await server.inject({ method: 'PATCH', url: '/api/voice', headers: auth, payload: { provider: null } })
  assert.equal((await read()).provider, null)
  const off = await server.inject({ method: 'POST', url: '/api/voice/transcribe', headers: wav, payload: Buffer.alloc(44) })
  assert.deepEqual([off.statusCode, off.json()], [409, { reason: 'no-key' }])
})
