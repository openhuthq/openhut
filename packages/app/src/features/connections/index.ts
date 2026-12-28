import { lazyView } from '@/components/error-boundary'

export { AppsSettings, AppsSheet } from './components/connections-view'
export { CloudflareSetup } from './components/cloudflare-setup'
export { GitHubDialogs, GitHubRow } from './components/github-app'
export { ForBot } from './for-bot'
export const AddAppDialog = lazyView(() => import('./components/add-app').then((module) => module.AddAppDialog))
export const ToolPermissionsDialog = lazyView(() => import('./components/tool-permissions').then((module) => module.ToolPermissionsDialog))
