import { config } from '../../../server/platform/config.ts'
import { settings } from '../../../server/platform/settings.ts'
import { codex as chatgpt } from '../../../server/integrations/codex/codex.ts'
import { listed, type Provider } from './shared.ts'

const MODELS = [
  listed('gpt-6.3-astra', { name: 'GPT-6.3-Astra', contextLength: 272000 }),
  listed('gpt-6.2-sol', { name: 'GPT-6.2-Sol', contextLength: 500000 }),
  listed('gpt-6.2-astra', { name: 'GPT-6.2-Astra', contextLength: 272000 }),
  listed('gpt-6.1-terra', { name: 'GPT-6.1 Terra', contextLength: 500000 }),
  listed('gpt-6.1-sol', { name: 'GPT-6.1-Sol', contextLength: 500000 }),
  listed('gpt-6-astra', { name: 'GPT-6-Astra', contextLength: 272000 }),
  listed('gpt-6-sol', { name: 'GPT-6-Sol', contextLength: 272000 }),
  listed('gpt-6-luna', { name: 'GPT-6-Luna', contextLength: 272000 }),
  listed('gpt-5.6-luna', { name: 'GPT-5.6-Luna', contextLength: 272000 }),
]

export const codex: Provider = {
  id: 'codex',
  seed: MODELS,
  connected: () => !!settings.codexTokens(),
  listModels: async () => MODELS,
  upstream: {
    name: 'codex',
    origin: config.codexApi,
    allow: ({ method, path }) => (method === 'POST' && ['/responses', '/responses/compact', '/alpha/search', '/images/generations', '/images/edits'].includes(path)) || (method === 'GET' && path === '/models'),
    credential: () => chatgpt.accessToken(),
    apply: ({ out, secret }) => {
      out.headers.set('authorization', `Bearer ${secret}`)
      const account = chatgpt.accountOf(secret)
      if (account) out.headers.set('chatgpt-account-id', account)
    },
  },
  route: ({ model }) => ({ model }),
}
