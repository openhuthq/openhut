import { AGENT_DIALOGS, type AgentDialog } from '../config/paths.ts'

export type Route =
  | { page: 'home'; adding: boolean }
  | { page: 'agent'; agentId: string; dialog: AgentDialog | undefined; detail: string | undefined; threadId?: string; artifactId?: string }
  | { page: 'connections' }
  | { page: 'inbox' }
  | { page: 'work' }
  | { page: 'new-thread' }
  | { page: 'settings'; tab: string }
  | { page: 'missing' }

const DETAILED = new Set<AgentDialog>(['skills', 'routines', 'webhooks', 'apps', 'setup', 'customize'])

const MISSING: Route = { page: 'missing' }

export function routeOf(path: string): Route {
  // Connection sheets validate their own segments, including malformed escapes.
  if (path === '/connections' || path.startsWith('/connections/')) return { page: 'connections' }
  let parts: string[]
  try { parts = path.split('/').slice(1).map(decodeURIComponent) } catch { return MISSING }
  const [section = '', id = '', dialog = '', detail = '', ...rest] = parts
  if (section === 'threads' && id === 'new' && !dialog) return { page: 'new-thread' }
  if ((section === 'inbox' || section === 'home') && !id) return { page: 'inbox' }
  if ((section === 'work' || section === 'tasks') && !id) return { page: 'work' }
  if (section === 'settings') return { page: 'settings', tab: id }
  if (section === 'agents' && dialog === 'threads' && detail && rest.length === 2 && rest[0] === 'a' && rest[1]) return { page: 'agent', agentId: id, dialog: undefined, detail: undefined, threadId: detail, artifactId: rest[1] }
  if (rest.length) return MISSING
  if (section === '' || (section === 'agents' && !id)) return { page: 'home', adding: false }
  if (section === 'new' && !id) return { page: 'home', adding: true }
  if (section !== 'agents') return MISSING
  if (dialog === 'threads' && detail) return { page: 'agent', agentId: id, dialog: undefined, detail: undefined, threadId: detail }
  if (dialog === 'a' && detail) return { page: 'agent', agentId: id, dialog: undefined, detail: undefined, artifactId: detail }
  if (!dialog) return { page: 'agent', agentId: id, dialog: undefined, detail: undefined }
  const known = AGENT_DIALOGS.find((each) => each === dialog)
  if (!known || (detail && !DETAILED.has(known))) return MISSING
  return { page: 'agent', agentId: id, dialog: known, detail: detail || undefined }
}
