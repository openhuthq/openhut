import { statfs } from 'node:fs/promises'
import { connect } from 'node:tls'
import { sql } from 'kysely'
import { config, MINUTE } from './config.ts'
import { db } from './db.ts'
import { deps } from './deps.ts'

export type Check = { name: string; ok: boolean; detail: string }
const HOUR = 60 * MINUTE

async function events(kind: string, since: Date) {
  return db.selectFrom('event').select(['ms']).where('kind', '=', kind).where('at', '>', since).execute()
}

export function p95(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]!
}

function certDaysLeft(host: string): Promise<number> {
  return new Promise((done) => {
    const socket = connect({ host, port: 443, servername: host, timeout: 10_000 }, () => {
      const until = new Date(socket.getPeerCertificate().valid_to).getTime()
      socket.end()
      done((until - Date.now()) / (24 * HOUR))
    })
    socket.on('error', () => done(-1)).on('timeout', () => { socket.destroy(); done(-1) })
  })
}

const settle = async (name: string, run: () => Promise<Check>): Promise<Check> => run().catch((error: unknown) => ({ name, ok: false, detail: `the check failed: ${error instanceof Error ? error.message : String(error)}` }))

export async function checks(): Promise<Check[]> {
  const now = deps.now()
  const hourAgo = new Date(now.getTime() - HOUR)
  return Promise.all([
    settle('sync', async () => {
      const last = await db.selectFrom('event').select(sql<Date | null>`max(at)`.as('at')).where('kind', '=', 'sync_ok').executeTakeFirst()
      const age = last?.at ? now.getTime() - new Date(last.at).getTime() : Infinity
      return { name: 'sync', ok: age < 15 * MINUTE, detail: `last successful sync ${Number.isFinite(age) ? `${Math.round(age / MINUTE)} min ago` : 'never'}` }
    }),
    settle('wakes', async () => {
      const ok = (await events('wake_ok', hourAgo)).map((row) => row.ms ?? 0)
      const failed = (await events('wake_failed', hourAgo)).length
      const slow = p95(ok)
      return { name: 'wakes', ok: failed === 0 && slow <= 60_000, detail: `${failed} failed wakes in the last hour, p95 ${Math.round(slow / 1000)} s over ${ok.length}` }
    }),
    settle('boat errors', async () => {
      const n = (await events('boat_error', hourAgo)).length
      return { name: 'boat errors', ok: n <= 3, detail: `${n} Boat errors in the last hour` }
    }),
    settle('boat starts', async () => {
      const limits = await deps.boat.limits()
      const used = limits.dayLimit === Infinity ? 0 : limits.dayUsed / limits.dayLimit
      const wallet = limits.wallet ?? Infinity
      return { name: 'boat starts', ok: used < 0.7 && wallet >= 10, detail: `${limits.dayUsed} of ${limits.dayLimit} starts today, wallet $${limits.wallet ?? '?'}` }
    }),
    settle('openrouter balance', async () => {
      const credits = await deps.openrouter.credits()
      const left = credits.total ? (credits.total - credits.used) / credits.total : 0
      return { name: 'openrouter balance', ok: left >= 0.3, detail: `$${(credits.total - credits.used).toFixed(2)} left of $${credits.total.toFixed(2)}` }
    }),
    settle('spend per hour', async () => {
      const row = await db.selectFrom('ledger').select(sql<string>`coalesce(sum(micros), 0)`.as('micros')).where('kind', '=', 'ai').where('at', '>', hourAgo).executeTakeFirstOrThrow()
      const usd = Number(row.micros) / 1_000_000
      return { name: 'spend per hour', ok: usd <= config.spendPerHourAlertUsd, detail: `$${usd.toFixed(2)} of AI in the last hour` }
    }),
    settle('awake with no turn', async () => {
      const twoHours = new Date(now.getTime() - 2 * HOUR)
      const rows = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').select('org.slug').where('machine.state', '=', 'awake')
        .where('machine.state_at', '<', twoHours).where((eb) => eb.or([eb('machine.last_turn_at', 'is', null), eb('machine.last_turn_at', '<', twoHours)])).execute()
      return { name: 'awake with no turn', ok: rows.length === 0, detail: rows.length ? `awake over 2 h with no turn: ${rows.map((row) => row.slug).join(', ')}` : 'none' }
    }),
    settle('snapshots', async () => {
      const stale = new Date(now.getTime() - 26 * HOUR)
      const rows = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').select('org.slug').where('org.deleted_at', 'is', null)
        .where('machine.box_id', 'is not', null).where('org.created_at', '<', stale)
        .where((eb) => eb.or([eb('machine.snapshot_at', 'is', null), eb('machine.snapshot_at', '<', stale)])).execute()
      return { name: 'snapshots', ok: rows.length === 0, detail: rows.length ? `no snapshot in 26 h: ${rows.map((row) => row.slug).join(', ')}` : 'all fresh' }
    }),
    settle('dead letters', async () => {
      const n = await db.selectFrom('webhook').select(sql<string>`count(*)`.as('n')).where('dead_at', '>', hourAgo).executeTakeFirstOrThrow()
      return { name: 'dead letters', ok: Number(n.n) === 0, detail: `${n.n} webhooks dead-lettered in the last hour` }
    }),
    settle('disk', async () => {
      const disk = await statfs('/')
      const free = disk.bavail / disk.blocks
      return { name: 'disk', ok: free >= 0.15, detail: `${Math.round(free * 100)}% free` }
    }),
    settle('certificate', async () => {
      if (!config.url.startsWith('https:')) return { name: 'certificate', ok: true, detail: 'no TLS here' }
      const days = await certDaysLeft(new URL(config.url).hostname)
      return { name: 'certificate', ok: days >= 14, detail: days < 0 ? 'could not read the certificate' : `${Math.floor(days)} days left` }
    }),
  ])
}

const failing = new Set<string>()

export async function runChecks(): Promise<Check[]> {
  const results = await checks()
  for (const check of results) {
    if (!check.ok && !failing.has(check.name)) await deps.alert(`Check failing: ${check.name}: ${check.detail}`)
    if (check.ok && failing.has(check.name)) await deps.alert(`Check back to normal: ${check.name}: ${check.detail}`)
    if (check.ok) failing.delete(check.name)
    else failing.add(check.name)
  }
  if (config.heartbeatUrl) await fetch(config.heartbeatUrl, { signal: AbortSignal.timeout(10_000) }).catch(() => undefined)
  return results
}
