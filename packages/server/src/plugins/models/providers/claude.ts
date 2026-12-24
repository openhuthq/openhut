import { config } from '../../../server/platform/config.ts'
import { settings } from '../../../server/platform/settings.ts'
import { seatLimits } from '../../../server/admin/seat-limits.ts'
import { listed, refuse, type Provider } from './shared.ts'

const MODELS = [
  listed('opus', { name: 'Opus 5.6', note: 'Most capable' }),
  listed('sonnet', { name: 'Sonnet 5.5', note: 'Fast and capable' }),
  listed('haiku', { name: 'Haiku 5.5', note: 'Fastest' }),
]

const IDS: Record<string, string> = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' }

export const claude: Provider = {
  id: 'claude',
  seed: MODELS,
  connected: () => config.modelMode === 'test' || !!settings.seatToken(),
  listModels: async () => MODELS,
  upstream: {
    name: 'anthropic',
    origin: config.anthropicApi,
    allow: ({ method, path }) => method === 'POST' && (path === '/v1/messages' || path === '/v1/messages/count_tokens'),
    credential: async () => settings.seatToken() || refuse('Claude isn\'t signed in on this computer. Sign in under Settings › AI Providers.'),
    apply: ({ out, secret }) => out.headers.set('authorization', `Bearer ${secret}`),
    observe: (headers) => seatLimits.observe(headers),
  },
  route: ({ model }) => ({ model: IDS[model] ?? model }),
}
