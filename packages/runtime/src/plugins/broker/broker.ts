import { randomBytes } from 'node:crypto'
import { publicAddress } from '../../server/platform/address.ts'
import { config } from '../../server/platform/config.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { settings, type GithubApp, type GoogleClient } from '../../server/platform/settings.ts'

export const broker = {
  redirectUrl: (): string => config.cloud ? `${config.cloud}/oauth/callback` : `${publicAddress()}/api/connection-authorizations/callback`,

  newState: (): string => {
    const state = randomBytes(24).toString('base64url')
    return config.cloud ? `${orgScope.slugOf(orgScope.current())}.${state}` : state
  },

  async configure({ githubApp, googleClient }: { githubApp?: GithubApp; googleClient?: GoogleClient }): Promise<void> {
    if (githubApp) await settings.setGithubApp(githubApp)
    if (googleClient) await settings.setGoogleClient(googleClient)
  },
}
