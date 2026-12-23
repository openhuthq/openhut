export const ME_KEY = ['me']
export const USAGE_KEY = ['usage']
export const BOTS_KEY = ['bots']
export const BOT_KEY = ['bot']
export const ACCESS_CHANGES_KEY = ['access-changes']
export const THREADS_KEY = ['threads']

export function startFailedKey(botId: string) {
  return ['start-failed', botId]
}

export function botKey(botId: string) {
  return [...BOT_KEY, botId]
}

export function connectionToolsKey(connectionId: string) {
  return ['connection-tools', connectionId]
}

export function botToolsKey(botId: string) {
  return ['bot-tools', botId]
}

export function botConnectionToolsKey({ agentId: botId, connectionId }: { agentId: string; connectionId: string }) {
  return [...botToolsKey(botId), connectionId]
}

export function botEventsKey(botId: string) {
  return ['bot-events', botId]
}

export const INSTALL_SETTINGS_KEY = ['install-settings']

export function botSecretsKey(botId: string) {
  return ['bot-secrets', botId]
}

export function botFaceKey(botId: string) {
  return ['bot-face', botId]
}

export const GITHUB_APP_KEY = ['github-app']

export function githubWaitsKey(askId: string) {
  return ['github-waits', askId]
}

export function githubPublicOrgsKey(login: string) {
  return ['github-public-orgs', login.toLowerCase()]
}

export const UPDATES_KEY = ['updates']

export function webhookSetupKey({ botId, webhookId }: { botId: string; webhookId: string }) {
  return ['webhook-setup', botId, webhookId]
}

export const DELEGATIONS_KEY = ['delegations']
export const THREAD_KEY = ['thread']

export function delegationsKey(parentId: string) {
  return [...DELEGATIONS_KEY, parentId]
}

export function threadKey(threadId: string) {
  return [...THREAD_KEY, threadId]
}

export function conversationsKey(channelId: string) {
  return ['conversations', channelId]
}

export const SKILL_KEY = ['skill']

export function skillKey(skillId: string) {
  return [...SKILL_KEY, skillId]
}

export const MEMORY_KEY = ['memory']

export function memoryKey(botId: string) {
  return [...MEMORY_KEY, botId]
}

export const SETUP_KEY = ['setup']

export function inviteKey(token: string) {
  return ['invite', token]
}

export const ADMIN_KEY = ['admin']
export const SEAT_USAGE_KEY = ['seat-usage']

export function codexSignInKey(id: string | undefined) {
  return ['codex-sign-in', id]
}

export function homeFilesKey({ threadId, paths }: { threadId: string; paths: string[] }) {
  return ['thread-files', threadId, paths]
}

export function homeFileKey({ botId, path }: { botId: string; path: string }) {
  return ['home-file', botId, path] as const
}

export function fileSizeKey({ botId, path }: { botId: string; path: string }) {
  return ['file-size', botId, path]
}

export function thumbKey({ botId, path }: { botId: string; path: string }) {
  return ['thumb', botId, path]
}

export const WORK_KEY = ['work']
export const PHONES_KEY = ['phones']
export const CLOUD_KEY = ['cloud']
export const CREDITS_KEY = ['credits']

export function cloudSlugKey(slug: string) {
  return ['cloud', 'slug', slug]
}

export const VOICE_KEY = ['voice']
export const MCP_APPS_KEY = ['mcp-apps']
export const AUTH_SESSION_KEY = ['auth-session']

export const THREAD_RECOVERY_KEY = ['thread-recovery']
export const PUSH_KEY = ['push-settings']
