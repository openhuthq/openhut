import * as z from 'zod/mini'
import { config } from '../../server/platform/config.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { settings } from '../../server/platform/settings.ts'
import { providerService } from './provider-service.ts'

const WELCOME_USD = 5
const LABEL = 'OpenHut Credits'
const Key = z.object({ data: z.object({ limit: z.nullable(z.number()), usage: z.number() }) })

export const credits = {
  async open({ slug }: { slug: string }): Promise<void> {
    if (settings.creditsKey()) return
    const made = z.object({ key: z.string(), data: z.object({ hash: z.string() }) }).parse(await call({ method: 'POST', path: '/keys', body: { name: `openhut:${slug}`, limit: WELCOME_USD, limit_reset: null } }))
    await settings.setCreditsKey(made.data.hash)
    await providerService.setKey({ id: 'credits', key: made.key, label: LABEL })
  },

  async balance(): Promise<{ object: 'balance'; granted: number; used: number; left: number }> {
    const { data } = Key.parse(await call({ method: 'GET', path: `/keys/${hash()}` }))
    const granted = data.limit ?? 0
    return { object: 'balance', granted, used: data.usage, left: Math.max(0, granted - data.usage) }
  },

  async grant({ usd }: { usd: number }): Promise<void> {
    const { granted } = await credits.balance()
    await call({ method: 'PATCH', path: `/keys/${hash()}`, body: { limit: granted + usd } })
  },
}

function hash(): string {
  const key = settings.creditsKey()
  if (!key) throw new HttpError(409, 'This org has no credits yet.')
  return key
}

async function call({ method, path, body }: { method: string; path: string; body?: unknown }): Promise<unknown> {
  if (!config.openrouterProvisioningKey) throw new HttpError(503, 'Credits aren’t set up on this server yet.')
  const res = await fetch(`${config.openrouterApi}/v1${path}`, {
    method, signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${config.openrouterProvisioningKey}`, 'content-type': 'application/json' },
    ...body !== undefined && { body: JSON.stringify(body) },
  })
  if (!res.ok) throw new HttpError(502, `OpenRouter answered ${res.status} to ${method} ${path.replace(/\/keys\/[^/]+/, '/keys/…')}.`)
  return res.json()
}
