export const SOURCES = ['search', 'organic', 'reddit', 'github', 'x', 'direct', 'other'] as const
export type Source = typeof SOURCES[number]

export const DEVICES = ['web', 'phone'] as const
export type Device = typeof DEVICES[number]

type Shape = { text: readonly string[]; numbers: readonly string[] }
export const TELEMETRY_EVENTS = {
  web_app_clicked: { text: ['location', 'source'], numbers: [] },
  self_host_clicked: { text: ['location', 'source'], numbers: [] },
  download_clicked: { text: ['platform', 'location', 'source'], numbers: [] },
  signup_opened: { text: ['source', 'device'], numbers: [] },
  server_identified: { text: [], numbers: ['agents'] },
  team_country: { text: [], numbers: [] },
  team_created: { text: ['source', 'device'], numbers: [] },
  model_picked: { text: ['model'], numbers: [] },
  model_failed: { text: ['model', 'reason'], numbers: [] },
  model_connected: { text: ['model'], numbers: [] },
  first_message_sent: { text: ['wording'], numbers: [] },
  member_joined: { text: [], numbers: [] },
  run_finished: { text: ['asked_by', 'outcome'], numbers: ['ms', 'cost_usd', 'tokens'] },
  container_stopped: { text: [], numbers: ['cost_usd'] },
  credits_exhausted: { text: [], numbers: [] },
} as const satisfies Record<string, Shape>

export const TELEMETRY_MAX_BATCH = 100
export const BROWSER_EVENTS: readonly TelemetryName[] = ['web_app_clicked', 'self_host_clicked', 'download_clicked', 'signup_opened']
export const INSTALL_KINDS = ['cloud', 'server'] as const

export type TelemetryName = keyof typeof TELEMETRY_EVENTS
export type TelemetryEvent = { id?: string; name: TelemetryName; properties: Record<string, string | number>; at: number }
export type InstallKind = typeof INSTALL_KINDS[number]
export type TelemetryBatch = { instance?: string; version?: string; kind?: InstallKind; label?: string; teamName?: string; ownerDomain?: string; country?: string; events: TelemetryEvent[] }

const VALUE = /^[A-Za-z0-9][\w.+-]{0,31}$/
const MAX_NUMBER = 1_000_000_000
const MAX_AGE_MS = 90 * 86_400_000
const MAX_AHEAD_MS = 3_600_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const VERSION = /^[\w.+-]{1,32}$/
const COUNTRY = /^[A-Z]{2}$/

export const isCountry = (value: unknown): value is string => typeof value === 'string' && COUNTRY.test(value) && value !== 'XX'

// Self-hosted servers have 250 network slots, one per agent.
export const isAgentCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 250

export function isTelemetryName(name: string): name is TelemetryName {
  return Object.hasOwn(TELEMETRY_EVENTS, name)
}

export function telemetryEvent({ id, name, properties = {}, at = Date.now() }: { id?: string; name: string; properties?: Record<string, unknown>; at?: number }): TelemetryEvent | undefined {
  if (!isTelemetryName(name) || (id !== undefined && !UUID.test(id))) return undefined
  const { text, numbers }: Shape = TELEMETRY_EVENTS[name]
  const now = Date.now()
  if (!Number.isFinite(at) || at < now - MAX_AGE_MS || at > now + MAX_AHEAD_MS) return undefined
  const kept = [
    ...text.filter((key) => VALUE.test(String(properties[key] ?? ''))).map((key) => [key, String(properties[key])] as const),
    ...numbers.flatMap((key) => {
      const value = properties[key]
      if (key === 'agents' && !isAgentCount(value)) return []
      return typeof value === 'number' && value >= 0 && value <= MAX_NUMBER && (key !== 'tokens' || Number.isInteger(value)) ? [[key, value] as const] : []
    }),
  ]
  return { ...id && { id }, name, properties: Object.fromEntries(kept), at: Math.trunc(at) }
}

export function telemetryTeamName(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (text && !/^team\s*#?\d+$/i.test(text) && text.length <= 80 && !text.includes('://') && !/[@<>\p{Cc}\p{Bidi_Control}]/u.test(text)) return text
}

// Batch labels are optional. Never treat browser text or a full URL as an install label.
export function telemetryLabel(kind: unknown, value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (kind === 'cloud') return telemetryTeamName(text)
  if (kind !== 'server' || text.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(text)) return
  if (/\.(?:local|localhost|internal|lan|home|arpa|invalid|test|example|onion|ts\.net)$/i.test(text)) return
  return text.toLowerCase()
}

const PERSONAL_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'icloud.com', 'me.com', 'mac.com',
  'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'hey.com', 'fastmail.com', 'gmx.com', 'mail.com', 'yandex.com', 'qq.com',
  'privaterelay.appleid.com', 'example.com', 'example.org', 'example.net',
])

export function telemetryOwnerDomain(value: unknown): string | undefined {
  const domain = telemetryLabel('server', value)
  if (domain && !PERSONAL_MAIL.has(domain) && !/^(?:yahoo|hotmail|outlook|live|gmx|yandex)\.(?:com?\.)?[a-z]{2}$/.test(domain)) return domain
}

export function telemetryHostname(address?: string | null): string | undefined {
  if (!address || !URL.canParse(address)) return
  const url = new URL(address)
  if (url.protocol === 'https:' && !url.username && !url.password) return telemetryLabel('server', url.hostname)
}

export function telemetryBatch(value: unknown): TelemetryBatch | undefined {
  if (!isRecord(value) || !Array.isArray(value.events) || value.events.length > TELEMETRY_MAX_BATCH) return undefined
  const { instance, version, country } = value
  const anonymous = instance === undefined && version === undefined
  if (!anonymous && (typeof instance !== 'string' || !UUID.test(instance) || typeof version !== 'string' || !VERSION.test(version))) return undefined
  const kind = INSTALL_KINDS.find((each) => each === value.kind)
  const label = anonymous ? undefined : telemetryLabel(kind, value.label)
  const teamName = !anonymous && kind === 'server' ? telemetryTeamName(value.teamName) : undefined
  const ownerDomain = !anonymous && kind === 'server' && !teamName ? telemetryOwnerDomain(value.ownerDomain) : undefined
  const events = value.events.flatMap((each) => {
    if (!isRecord(each) || typeof each.name !== 'string') return []
    const event = telemetryEvent({ id: typeof each.id === 'string' ? each.id : undefined, name: each.name, properties: isRecord(each.properties) ? each.properties : {}, at: typeof each.at === 'number' ? each.at : undefined })
    return event ? [event] : []
  })
  return { ...!anonymous && { instance, version }, ...kind && { kind }, ...label && { label }, ...teamName && { teamName }, ...ownerDomain && { ownerDomain }, ...!anonymous && isCountry(country) && { country }, events }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
