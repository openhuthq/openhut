import { randomBytes } from 'node:crypto'
import { basePath, publicAddress } from '../../server/platform/address.ts'
import { config } from '../../server/platform/config.ts'
import { settings, type GithubApp, type GoogleClient } from '../../server/platform/settings.ts'

export const broker = {
  redirectUrl: (): string => config.cloudUrl ? `${config.cloudUrl}/oauth/callback` : `${publicAddress()}/api/connection-authorizations/callback`,

  newState: (): string => {
    const state = randomBytes(24).toString('base64url')
    const org = basePath().slice(1)
    return config.cloudUrl && org ? `${org}.${state}` : state
  },

  async configure({ githubApp, googleClient }: { githubApp?: GithubApp; googleClient?: GoogleClient }): Promise<void> {
    if (githubApp) await settings.setGithubApp(githubApp)
    if (googleClient) await settings.setGoogleClient(googleClient)
  },
}
