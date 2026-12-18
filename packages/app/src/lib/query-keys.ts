export const ME_KEY = ['me']
export const USAGE_KEY = ['usage']
export const COMPUTERS_KEY = ['computers']
export const AGENTS_KEY = ['agents']
export const CONNECTIONS_KEY = ['connections']
export const GRANTS_KEY = ['grants']
export const ACCESS_CHANGES_KEY = ['access-changes']
export const THREADS_KEY = ['threads']
export const PEOPLE_KEY = ['people']

export function grantsKey(filter: { agentId: string } | { connectionId: string }) {
  return [...GRANTS_KEY, filter]
}
export const PROVIDERS_KEY = ['providers']

export function startFailedKey(agentId: string) {
  return ['start-failed', agentId]
}

export function agentKey(agentId: string) {
  return [...AGENTS_KEY, agentId]
}

export function connectionToolsKey(connectionId: string) {
  return ['connection-tools', connectionId]
}

export function agentToolsKey(agentId: string) {
  return ['agent-tools', agentId]
}

export function agentConnectionToolsKey({ agentId, connectionId }: { agentId: string; connectionId: string }) {
  return [...agentToolsKey(agentId), connectionId]
}

export function agentEventsKey(agentId: string) {
  return ['agent-events', agentId]
}

export const ROUTINES_KEY = ['routines']

export function routinesKey(agentId: string) {
  return [...ROUTINES_KEY, agentId]
}

export function webhooksKey(agentId: string) {
  return ['webhooks', agentId]
}

export const ASKS_KEY = ['asks']

export const INBOX_KEY = [...ASKS_KEY, 'inbox']

export function asksKey(agentId: string) {
  return [...ASKS_KEY, agentId]
}

export const INSTALL_SETTINGS_KEY = ['install-settings']

export function agentSecretsKey(agentId: string) {
  return ['agent-secrets', agentId]
}

export function agentFaceKey(agentId: string) {
  return ['agent-face', agentId]
}

export const GITHUB_APP_KEY = ['github-app']

export function githubWaitsKey(askId: string) {
  return ['github-waits', askId]
}

export function githubPublicOrgsKey(login: string) {
  return ['github-public-orgs', login.toLowerCase()]
}

export const UPDATES_KEY = ['updates']

export function webhookSetupKey({ agentId, webhookId }: { agentId: string; webhookId: string }) {
  return [...webhooksKey(agentId), webhookId, 'setup']
}

export const THREAD_KEY = [...THREADS_KEY, 'thread']

export const LISTED_THREADS_KEY = [...THREADS_KEY, 'listed']

export function delegationsKey(parentId: string) {
  return [...LISTED_THREADS_KEY, 'delegations', parentId]
}

export function listedThreadsKey({ mine, archived }: { mine: boolean; archived: boolean }) {
  return [...LISTED_THREADS_KEY, mine ? 'mine' : 'everyone', archived ? 'archived' : 'open']
}

export function threadKey(threadId: string) {
  return [...THREAD_KEY, threadId]
}

export const CHANNELS_KEY = ['channels']

export function channelsKey(agentId: string) {
  return [...CHANNELS_KEY, agentId]
}

export function conversationsKey(channelId: string) {
  return ['conversations', channelId]
}

export const SKILLS_KEY = ['skills']
export const SKILL_KEY = ['skill']

export function skillsKey(agentId: string) {
  return [...SKILLS_KEY, agentId]
}

export function skillKey(skillId: string) {
  return [...SKILL_KEY, skillId]
}

export const MEMORY_KEY = ['memory']

export function memoryKey(agentId: string) {
  return [...MEMORY_KEY, agentId]
}

export const SETUP_KEY = ['setup']

export function inviteKey(token: string) {
  return ['invite', token]
}

export const INVITES_KEY = ['invites']
export const ADMIN_KEY = ['admin']
export const SEAT_USAGE_KEY = ['seat-usage']

export function codexSignInKey(id: string | undefined) {
  return ['codex-sign-in', id]
}

export function connectionKey(connectionId: string) {
  return [...CONNECTIONS_KEY, connectionId]
}


export function homeFilesKey({ threadId, paths }: { threadId: string; paths: string[] }) {
  return [...THREADS_KEY, 'files', threadId, paths]
}

export function homeFileKey({ agentId, path }: { agentId: string; path: string }) {
  return ['home-file', agentId, path] as const
}

export function fileSizeKey({ agentId, path }: { agentId: string; path: string }) {
  return [...THREADS_KEY, 'size', agentId, path]
}

export function thumbKey({ agentId, path }: { agentId: string; path: string }) {
  return [...THREADS_KEY, 'thumb', agentId, path]
}

export const WORK_KEY = ['work']
export const TEMPLATES_KEY = ['templates']
export const PHONES_KEY = ['phones']
export const CLOUD_KEY = ['cloud']
export const CREDITS_KEY = ['credits']

export function cloudSlugKey(slug: string) {
  return ['cloud', 'slug', slug]
}

export const VOICE_KEY = ['voice']
export const AUTH_SESSION_KEY = ['auth-session']

export const THREAD_RECOVERY_KEY = ['thread-recovery']
export const PUSH_KEY = ['push-settings']
