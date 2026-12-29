import { lazyView } from '@/components/error-boundary'

export { ConnectionsSettings, ConnectionsSheet } from './components/connections-view'
export { CloudflareSetup, signInPage } from './components/cloudflare-setup'
export { GitHubDialogs, GitHubRow } from './components/github-app'
export { ForBot } from './for-bot'
export const AddConnectionDialog = lazyView(() => import('./components/add-connection').then((module) => module.AddConnectionDialog))
export const ToolPermissionsDialog = lazyView(() => import('./components/tool-permissions').then((module) => module.ToolPermissionsDialog))
