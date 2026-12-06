export const AGENT_DIALOGS = ['new', 'does', 'customize', 'memory', 'skills', 'routines', 'slack', 'whatsapp', 'telegram', 'discord', 'browser', 'apps', 'activity', 'keys', 'webhooks', 'setup'] as const

export const INBOX_PATH = '/inbox'
export const NEW_THREAD_PATH = '/threads/new'
export type AgentDialog = typeof AGENT_DIALOGS[number]

export function agentPath({ agentId, dialog, detail }: { agentId: string; dialog?: AgentDialog; detail?: string }) {
  return `/agents/${encodeURIComponent(agentId)}${dialog ? `/${dialog}` : ''}${detail ? `/${encodeURIComponent(detail)}` : ''}`
}

export function threadRoute({ agentId, threadId }: { agentId: string; threadId: string }) {
  return threadId === agentId ? agentPath({ agentId }) : `${agentPath({ agentId })}/threads/${encodeURIComponent(threadId)}`
}

export function goneAgentPath({ agentId, listed }: { agentId: string; listed: string[] }) {
  return listed.includes(agentId) ? undefined : '/'
}

export function artifactPath({ agentId, threadId, artifactId }: { agentId: string; threadId: string; artifactId: string }) {
  return `${threadRoute({ agentId, threadId })}/a/${encodeURIComponent(artifactId)}`
}
