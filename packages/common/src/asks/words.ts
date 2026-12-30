import type { Ask } from './ask.ts'

type Asked = Pick<Ask, 'kind' | 'title' | 'input'>

const GROUPS = ['read', 'create', 'update', 'delete', 'other']
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/
const HIDDEN = /^(id|botToken|agent|tool|action|before)$|Id$/

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const list = (value: unknown): string => Array.isArray(value) ? value.join(', ') : ''

export const askTitle = ({ input, title }: Asked): string => input.name === 'github_actions_run_trigger' ? title.replace(/^Run actions trigger\b/, 'Run GitHub workflows') : title

export function askFields(ask: Asked): [string, string][] {
  return fieldsOf(ask).filter(([, value]) => value != null && value !== '').map(([label, value]) => [label, display(value)])
}

function fieldsOf({ kind, title, input }: Asked): [string, unknown][] {
  const discord = input.kind === 'discord' || /\bon Discord\b/.test(title)
  switch (kind) {
    case 'add_secret': return [['Key name', input.name], ['Sent only to', list(input.hosts)]]
    case 'add_app_key': return [['Key name', input.name]]
    case 'add_webhook': return [['Events', input.threads === 'each' ? 'Each one on its own' : 'Related ones together']]
    case 'add_connection': return connectionFields(input)
    case 'add_channel': case 'update_channel': return discord ? [['Channels', list(input.allowed)]] : [['Your Telegram ID', input.ownerAddress], ['Who can message it', whoCan(input)]]
    case 'remove_channel': case 'move_routine': case 'publish_app': case 'unpublish_app': case 'delete_app': return []
    case 'call_tool': return plain(Object.entries(record(input.arguments)))
    default: return plain(Object.entries(input).filter(([key]) => !HIDDEN.test(key)))
  }
}

function connectionFields({ kind, url, permissions }: Asked['input']): [string, unknown][] {
  const allowed = (group: string) => kind === 'composio' || group === 'read' || record(permissions)[group] === 'allow'
  const names = (groups: string[]) => groups.map((group) => group === 'other' ? 'other actions' : group).join(', ')
  return [['Server', url], ['Allowed', names(GROUPS.filter(allowed))], ['Ask first', names(GROUPS.filter((group) => !allowed(group)))]]
}

function whoCan({ open, allowed }: Asked['input']): string {
  if (open === true) return 'Anyone'
  if (!allowed) return 'Only you and people you already allowed'
  return list(allowed) ? `You and ${list(allowed)}` : 'Only you'
}

function plain(entries: [string, unknown][]): [string, unknown][] {
  return entries.map(([key, value]) => [plainWord(key), value])
}

function plainWord(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function display(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return value.map(display).join(value.some((item) => item && typeof item === 'object') ? '\n\n' : ', ') || 'None'
  if (typeof value === 'string' && TIME.test(value)) return new Date(value).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  if (value && typeof value === 'object' && Object.keys(value).join() === 'text') return display(Object.values(value)[0])
  if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${plainWord(key)} · ${display(item)}`).join('\n')
  return String(value)
}
