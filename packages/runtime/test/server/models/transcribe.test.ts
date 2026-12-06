import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { migrate } from '../../../src/server/platform/db.ts'
import { transcribeController } from '../../../src/server/models/transcribe.ts'

await migrate()

async function app() {
  const server = Fastify()
  answerErrors(server)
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
