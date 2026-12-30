import { createHash } from 'node:crypto'
import type { FastifyRequest } from 'fastify'
import { config } from './config.ts'
import { log } from './events.ts'
import { HttpError } from './http-error.ts'

const WINDOW_MS = 15 * 60_000
const hits = new Map<string, { n: number; until: number }>()

export const normalizeEmail = (value: unknown): string =>
  typeof value === 'string' ? value.trim().toLowerCase() : ''

export const tokenKey = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 16)

export function requireUnder({ keys, max }: { keys: string[]; max: number }): void {
  const now = Date.now()
  const over = keys.filter(Boolean).map((key) => hits.get(key)).find((hit) => hit && hit.until > now && hit.n >= max)
  if (!over) return
  log.warn({ event: 'security.rate_limited', keys: keys.length, max })
  throw tooMany(over.until - now)
}

export function rateLimit({ keys, max, windowMs = WINDOW_MS }: { keys: string[]; max: number; windowMs?: number }): void {
  const now = Date.now()
  for (const key of keys) {
    if (!key) continue
    const hit = hits.get(key)
    const next = hit && hit.until > now ? { n: hit.n + 1, until: hit.until } : { n: 1, until: now + windowMs }
    hits.set(key, next)
    if (next.n > max) {
      log.warn({ event: 'security.rate_limited', bucket: key.split(':')[0], max })
      throw tooMany(next.until - now)
    }
  }
  if (hits.size > 50_000) for (const [key, hit] of hits) if (hit.until <= now) hits.delete(key)
}

export function clearLimits(prefix: string): void {
  for (const key of hits.keys()) if (key.startsWith(prefix)) hits.delete(key)
}

export function clientOf(req: FastifyRequest): string {
  if (config.cloud) {
    const cf = req.headers['cf-connecting-ip']
    const ip = Array.isArray(cf) ? cf[0] : cf
    if (ip && ip.trim()) return ip.trim()
  }
  return req.ip
}

function tooMany(left: number): HttpError {
  const minutes = Math.ceil(left / 60_000)
  return new HttpError(429, `Too many tries. Wait ${minutes === 1 ? 'a minute' : `${minutes} minutes`} and try again.`)
}
