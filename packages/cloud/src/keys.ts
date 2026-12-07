import { config, rules } from './config.ts'

export type OpenRouterKey = { hash: string; name: string; usage: number; limit: number | null; disabled: boolean }

export type OpenRouter = {
  create(input: { name: string; limit: number }): Promise<{ key: string; hash: string }>
  list(prefix: string): Promise<OpenRouterKey[]>
  get(hash: string): Promise<OpenRouterKey>
  patch(hash: string, change: { limit?: number; disabled?: boolean }): Promise<void>
  remove(hash: string): Promise<void>
  credits(): Promise<{ total: number; used: number }>
}

export class ProviderError extends Error {
  readonly status: number
  readonly code: string
  constructor({ status, code, message }: { status: number; code: string; message: string }) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!config.openrouterKey) throw new ProviderError({ status: 503, code: 'no_key', message: 'OpenRouter isn’t set up on this server yet.' })
  const reply = await fetch(`${config.openrouterApi}${path}`, {
    method, headers: { authorization: `Bearer ${config.openrouterKey}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  })
  const json = await reply.json().catch(() => null) as { error?: { code?: string | number; message?: string } } | null
  if (!reply.ok) throw new ProviderError({ status: reply.status, code: String(json?.error?.code ?? 'openrouter_error'), message: `OpenRouter answered ${reply.status} to ${method} ${path.replace(/\/keys\/[^/?]+/, '/keys/…')}.` })
  return json as T
}

export const openrouter: OpenRouter = {
  async create(input) {
    const made = await call<{ key: string; data: { hash: string } }>('POST', '/keys', { ...input, limit_reset: null })
    return { key: made.key, hash: made.data.hash }
  },
  async list(prefix) {
    const all: OpenRouterKey[] = []
    for (let offset = 0; ; offset += 100) {
      const { data } = await call<{ data: OpenRouterKey[] }>('GET', `/keys?include_disabled=true&offset=${offset}`)
      all.push(...data.filter((key) => key.name.startsWith(prefix)))
      if (data.length < 100) return all
    }
  },
  get: async (hash) => (await call<{ data: OpenRouterKey }>('GET', `/keys/${hash}`)).data,
  patch: async (hash, change) => { await call('PATCH', `/keys/${hash}`, change) },
  remove: async (hash) => { await call('DELETE', `/keys/${hash}`) },
  async credits() {
    const { data } = await call<{ data: { total_credits: number; total_usage: number } }>('GET', '/credits')
    return { total: data.total_credits, used: data.total_usage }
  },
}

export type KeyShare = { org: string; usage: number; lastHour: number; active: boolean }

export function keyLimits({ balance, orgs }: { balance: number; orgs: KeyShare[] }): Map<string, number> {
  const remaining = Math.max(0, balance)
  const spent = orgs.reduce((sum, org) => sum + org.lastHour, 0)
  const active = orgs.filter((org) => org.active || org.lastHour > 0)
  const shareOf = (org: KeyShare) => {
    if (spent > 0) return org.lastHour / spent
    if (active.length) return active.includes(org) ? 1 / active.length : 0
    return 1 / orgs.length
  }
  return new Map(orgs.map((org) => {
    const extra = Math.floor(remaining * shareOf(org))
    const floored = active.includes(org) ? Math.max(extra, Math.min(rules.floorMicros, remaining)) : extra
    return [org.org, org.usage + floored]
  }))
}
