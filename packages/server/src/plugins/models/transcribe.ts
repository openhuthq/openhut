import { UpdateVoice, VOICE_PROVIDERS, type Voice, type VoiceProviderId } from '@openhut/common/models/provider.ts'
import { config } from '../../server/platform/config.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { settings } from '../../server/platform/settings.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { providerService } from './provider-service.ts'
import { codex } from '../../server/integrations/codex/codex.ts'

const MAX_BYTES = 10 * 1024 * 1024
const TIMEOUT_MS = 60_000
const OPENROUTER_MODEL = 'openai/whisper-large-v3-turbo'
const OPENAI_MODEL = 'gpt-4o-mini-transcribe'
const UPSTREAM: Record<number, [status: number, reason: string]> = { 401: [502, 'rejected-key'], 402: [402, 'no-credits'], 403: [402, 'no-credits'], 429: [429, 'rate-limit'] }

export const transcribeController = defineController(async (app) => {
  app.addContentTypeParser('audio/wav', { parseAs: 'buffer', bodyLimit: MAX_BYTES }, (_req, body, done) => done(null, body))

  app.get('/voice', { config: { security: securityAccess.member() } }, async () => voice())

  app.patch('/voice', UpdateRequest, async (req) => {
    await settings.setVoiceProvider(req.body.provider ?? 'off')
    return voice()
  })

  app.post('/transcriptions', { config: { security: securityAccess.member() } }, async (req, reply) => {
    const provider = voice().provider
    if (!provider) return reply.code(409).send({ reason: 'no-key' })
    const res = await transcribe({ provider, audio: req.body as Buffer }).catch((err: unknown) => {
      log.warn({ event: 'voice.unreachable', provider, error: messageOf(err) })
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
})

export function voice(): Voice {
  const choices = VOICE_PROVIDERS.filter((id) => providerService.connected(id)).map((id) => ({ id, name: providerService.get({ id }).name }))
  const saved = settings.voiceProvider()
  const provider = saved === 'off' ? null : choices.find((choice) => choice.id === saved)?.id ?? choices[0]?.id ?? null
  return { object: 'voice', provider, choices }
}

async function transcribe({ provider, audio }: { provider: VoiceProviderId; audio: Buffer }): Promise<Response> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  if (provider === 'codex') {
    const token = await codex.accessToken()
    const form = new FormData()
    form.set('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), 'audio.wav')
    return fetch(config.chatgptTranscribe, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'chatgpt-account-id': codex.accountOf(token) ?? '', 'user-agent': 'codex-cli' }, body: form, signal })
  }
  const authorization = `Bearer ${settings.providerKey(provider)}`
  if (provider === 'openai') {
    const form = new FormData()
    form.set('model', OPENAI_MODEL)
    form.set('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), 'clip.wav')
    return fetch(`${config.openaiApi}/v1/audio/transcriptions`, { method: 'POST', headers: { authorization }, body: form, signal })
  }
  return fetch(`${config.openrouterApi}/v1/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ model: OPENROUTER_MODEL, input_audio: { data: audio.toString('base64'), format: 'wav' }, provider: { zdr: true } }),
    signal,
  })
}

const UpdateRequest = { config: { security: securityAccess.admin() }, schema: { body: UpdateVoice } }
