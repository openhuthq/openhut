import { config } from '../../platform/config.ts'
import { log } from '../../platform/events.ts'
import { HttpError, messageOf } from '../../platform/http-error.ts'
import { settings } from '../../platform/settings.ts'
import { seatLimits } from '../../admin/seat-limits.ts'
import type { Outgoing, Upstream } from '../../gateway/broker.ts'
import { listed, refuse, type Provider } from './shared.ts'

const PLUGIN = 'claude-subscription-directsdk-experimental'
const VERSION = '2023-06-01'
const TIMEOUT_MS = 20_000
const MODELS = [
  listed('opus', { name: 'Opus 5.5', note: 'Most capable' }),
  listed('sonnet', { name: 'Sonnet 5.5', note: 'Fast and capable' }),
  listed('haiku', { name: 'Haiku 5.5', note: 'Fastest' }),
]
const MESSAGES = new Set(['POST /v1/messages', 'POST /v1/messages/count_tokens'])
const apiKey = (): string => settings.providerKey('claude')

const harnessUpstream: Upstream = {
  name: 'claudecode',
  origin: config.anthropicApi,
  allow: ({ method, path }) => MESSAGES.has(`${method} ${path}`) || (method === 'GET' && path === '/v1/models'),
  credential: async () => apiKey() || refuse('Claude Code needs an Anthropic API key. Add one under Settings › Models.'),
  apply: ({ out, secret }) => withKey({ out, secret }),
}

function withKey({ out, secret }: { out: Outgoing; secret: string }): void {
  out.headers.set('x-api-key', secret)
  const betas = (out.headers.get('anthropic-beta') ?? '').split(',').map((beta) => beta.trim()).filter((beta) => beta && !beta.startsWith('oauth-'))
  if (betas.length) out.headers.set('anthropic-beta', betas.join(','))
  else out.headers.delete('anthropic-beta')
}

type ClaudeProvider = Provider & {
  harnessUpstream: Upstream
  apiKeyConnected: () => boolean
  harnessEnv: (ctx: { gateway: string; token: string }) => Record<string, string>
  checkKey: (key: string) => Promise<void>
}

export const claude: ClaudeProvider = {
  id: 'claude',
  seed: MODELS,
  connected: () => config.modelMode === 'test' || !!settings.seatToken() || !!apiKey(),
  listModels: async () => MODELS,
  upstream: {
    name: 'anthropic',
    origin: config.anthropicApi,
    allow: ({ method, path }) => MESSAGES.has(`${method} ${path}`),
    credential: async () => settings.seatToken() || apiKey() || refuse('Claude isn\'t signed in on this computer. Sign in under Settings › Models.'),
    apply: ({ out, secret }) => {
      if (secret === settings.seatToken()) return out.headers.set('authorization', `Bearer ${secret}`)
      withKey({ out, secret })
    },
    observe: (headers) => seatLimits.observe(headers),
  },
  route: ({ model }) => ({ provider: PLUGIN, model }),
  setup: ({ gateway, token }) => ({
    env: { CLAUDE_CODE_OAUTH_TOKEN: token },
    config: { plugins: { entries: { [PLUGIN]: { settings: { relay_upstream: `${gateway}/u/anthropic` } } } } },
  }),
  harnessUpstream,
  apiKeyConnected: () => !!apiKey(),
  harnessEnv: ({ gateway, token }) => ({
    ANTHROPIC_BASE_URL: `${gateway}/u/${harnessUpstream.name}`,
    ANTHROPIC_AUTH_TOKEN: token,
  }),
  async checkKey(key) {
    const res = await fetch(`${config.anthropicApi}/v1/models`, { headers: { 'x-api-key': key, 'anthropic-version': VERSION }, signal: AbortSignal.timeout(TIMEOUT_MS) })
      .catch((err: unknown) => {
        log.warn({ event: 'provider.unreachable', provider: 'claude', error: messageOf(err) })
        throw new HttpError(502, 'Anthropic didn\'t answer. Check your connection and try again.')
      })
    if (res.status === 401 || res.status === 403) throw new HttpError(400, 'Anthropic refused that key. Check it and try again.', { param: 'apiKey' })
    if (!res.ok) throw new HttpError(502, `Anthropic didn't check the key (HTTP ${res.status}). Try again in a minute.`)
  },
}
