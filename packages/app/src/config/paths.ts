export const BOT_DIALOGS = ['new', 'does', 'customize', 'memory', 'skills', 'routines', 'slack', 'telegram', 'discord', 'computer', 'connections', 'activity', 'keys', 'webhooks', 'setup'] as const

export const INBOX_PATH = '/inbox'

export const THREAD_PREFIX = 'thread:'
export type BotDialog = typeof BOT_DIALOGS[number]

export function botPath({ botId, dialog, detail }: { botId: string; dialog?: BotDialog; detail?: string }) {
  return `/bots/${encodeURIComponent(botId)}${dialog ? `/${dialog}` : ''}${detail ? `/${encodeURIComponent(detail)}` : ''}`
}

export function askPath({ botId, artifactId }: { botId: string; artifactId?: string }) {
  return `${botPath({ botId })}${artifactId ? `?app=${encodeURIComponent(artifactId)}` : ''}`
}

export function threadRoute({ botId, threadId }: { botId: string; threadId: string }) {
  return threadId === botId ? botPath({ botId }) : `${botPath({ botId })}/threads/${encodeURIComponent(threadId)}`
}

export function goneBotPath({ botId, listed }: { botId: string; listed: string[] }) {
  return listed.includes(botId) ? undefined : '/'
}

export function artifactPath({ botId, threadId, artifactId }: { botId: string; threadId: string; artifactId: string }) {
  return `${threadRoute({ botId, threadId })}/a/${encodeURIComponent(artifactId)}`
}
