import type { FastifyPluginAsync } from 'fastify'
import { config } from '../platform/config.ts'
import { log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { settings } from '../platform/settings.ts'
import { who } from '../team/identity.ts'

const MAX_BYTES = 10 * 1024 * 1024
const TIMEOUT_MS = 60_000
const MODEL = 'openai/whisper-large-v3-turbo'
const UPSTREAM: Record<number, [status: number, reason: string]> = { 401: [502, 'rejected-key'], 402: [402, 'no-credits'], 429: [429, 'rate-limit'] }

export const transcribeController: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (req) => { await who(req) })
  app.addContentTypeParser('audio/wav', { parseAs: 'buffer', bodyLimit: MAX_BYTES }, (_req, body, done) => done(null, body))

  app.post('/transcribe', async (req, reply) => {
    const key = settings.providerKey('openrouter')
    if (!key) return reply.code(409).send({ reason: 'no-key' })
    const res = await fetch(`${config.openrouterApi}/v1/audio/transcriptions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, input_audio: { data: (req.body as Buffer).toString('base64'), format: 'wav' }, provider: { zdr: true } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((err: unknown) => {
      log.warn({ event: 'voice.unreachable', error: messageOf(err) })
      return null
    })
    if (!res) return reply.code(502).send({ reason: 'failed' })
    if (!res.ok) {
      log.warn({ event: 'voice.transcribe_failed', status: res.status })
      const [status, reason] = UPSTREAM[res.status] ?? [502, 'failed']
      return reply.code(status).send({ reason })
    }
    const body = await res.json().catch(() => null) as { text?: unknown } | null
    if (typeof body?.text !== 'string') return reply.code(502).send({ reason: 'failed' })
    return { text: body.text.trim() }
  })
}
