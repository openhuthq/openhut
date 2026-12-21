import { config } from '../../../server/platform/config.ts'
import { settings } from '../../../server/platform/settings.ts'
import { antigravity as googleAntigravity } from '../../../server/integrations/antigravity/antigravity.ts'
import type { Provider } from './shared.ts'

export const antigravity: Provider = {
  id: 'antigravity',
  seed: [],
  connected: () => !!settings.antigravityTokens(),
  listModels: () => googleAntigravity.listModels(),
  upstream: {
    name: 'antigravity',
    origin: config.antigravityApi,
    allow: ({ method, path }) => method === 'POST' && path === '/v1internal:streamGenerateContent',
    credential: () => googleAntigravity.accessToken(),
    apply: ({ out, secret }) => {
      out.headers.set('authorization', `Bearer ${secret}`)
      out.headers.set('user-agent', 'antigravity/1.6.1')
      out.headers.set('x-goog-api-client', 'google-cloud-sdk vscode_cloudshelleditor/0.1')
    },
    body: (json) => {
      const project = googleAntigravity.projectId()
      return project && !json.project ? { ...json, project } : json
    },
  },
  route: ({ model }) => ({ model }),
}
