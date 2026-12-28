import { BOT_DIALOGS, type BotDialog } from '../config/paths.ts'
import { withoutBase } from '../lib/base.ts'

export type Route =
  | { page: 'home'; adding: boolean }
  | { page: 'bot'; botId: string; dialog: BotDialog | undefined; detail: string | undefined; threadId?: string; artifactId?: string }
  | { page: 'connections' }
  | { page: 'inbox' }
  | { page: 'apps'; appId?: string }
  | { page: 'settings'; tab: string }
  | { page: 'missing' }

const DETAILED = new Set<BotDialog>(['skills', 'routines', 'webhooks', 'connections', 'setup', 'customize'])

const MISSING: Route = { page: 'missing' }

export function linkToken(path: string) {
  const encoded = /^\/(?:invite|share)\/(.+)$/.exec(path)?.[1]
  if (!encoded) return undefined
  try { return decodeURIComponent(encoded) } catch { return undefined }
}

export function routeOf(path: string): Route {
  // Connection sheets validate their own segments, including malformed escapes.
  if (path === '/connections' || path.startsWith('/connections/')) return { page: 'connections' }
  let parts: string[]
  try { parts = path.split('/').slice(1).map(decodeURIComponent) } catch { return MISSING }
  const [section = '', id = '', dialog = '', detail = '', ...rest] = parts
  if ((section === 'inbox' || section === 'home') && !id) return { page: 'inbox' }
  if (section === 'apps' && !dialog) return { page: 'apps', ...id && { appId: id } }
  if (section === 'settings') return { page: 'settings', tab: id }
  if (section === 'bots' && dialog === 'threads' && detail && rest.length === 2 && rest[0] === 'a' && rest[1]) return { page: 'bot', botId: id, dialog: undefined, detail: undefined, ...detail !== id && { threadId: detail }, artifactId: rest[1] }
  if (rest.length) return MISSING
  if (section === '' || (section === 'bots' && !id)) return { page: 'home', adding: false }
  if (section === 'new' && !id) return { page: 'home', adding: true }
  if (section !== 'bots') return MISSING
  if (dialog === 'threads' && detail) return { page: 'bot', botId: id, dialog: undefined, detail: undefined, ...detail !== id && { threadId: detail } }
  if (dialog === 'a' && detail) return { page: 'bot', botId: id, dialog: undefined, detail: undefined, artifactId: detail }
  if (!dialog) return { page: 'bot', botId: id, dialog: undefined, detail: undefined }
  const known = BOT_DIALOGS.find((each) => each === dialog)
  if (!known || (detail && !DETAILED.has(known))) return MISSING
  return { page: 'bot', botId: id, dialog: known, detail: detail || undefined }
}

export function needsNoModel({ page }: Route): boolean {
  return page === 'apps' || page === 'settings' || page === 'connections'
}

export function fromOtherPage(): boolean {
  const from: unknown = history.state?.from
  const here = withoutBase(location.pathname).split('/').slice(0, 3).join('/')
  if (typeof from !== 'string') return false
  if (from === '/apps' || from === '/inbox') return true
  return from.startsWith('/bots/') && from !== here && !from.startsWith(`${here}/`)
}

export function hasParentEntry(from: unknown, parent: string) {
  return typeof from === 'string' && from.split('?')[0] === parent
}
