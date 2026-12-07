import { config } from './config.ts'
import { db, record } from './db.ts'
import { deps } from './deps.ts'
import { keyLimits, type OpenRouterKey } from './keys.ts'
import { ledger, toMicros, toUsd } from './ledger.ts'
import { machines } from './machines.ts'

async function liveOrgs(owner?: string) {
  let query = db.selectFrom('org').innerJoin('machine', 'machine.org_id', 'org.id')
    .select(['org.id', 'org.owner_id', 'org.key_hash', 'org.disabled', 'org.active_at', 'machine.box_id'])
    .where('org.deleted_at', 'is', null)
  if (owner) query = query.where('org.owner_id', '=', owner)
  return query.execute()
}

async function bookUsage({ orgs, keys }: { orgs: Awaited<ReturnType<typeof liveOrgs>>; keys: Map<string, OpenRouterKey> }): Promise<void> {
  for (const org of orgs) {
    const key = org.key_hash ? keys.get(org.key_hash) : undefined
    if (key) await ledger.book({ org: org.id, kind: 'ai', source: key.hash, cumulative: toMicros(key.usage) })
    if (org.box_id) await ledger.book({ org: org.id, kind: 'computer', source: org.box_id, cumulative: toMicros(await deps.boat.usage(org.box_id)) })
  }
}

async function applyLimits({ owner, keys }: { owner: string; keys: Map<string, OpenRouterKey> }): Promise<number> {
  const now = deps.now()
  const orgs = await liveOrgs(owner)
  const balance = await ledger.balance(owner)
  const lastHour = await ledger.lastHour(owner, now)
  const hourAgo = now.getTime() - 3_600_000
  const keyed = orgs.filter((org) => org.key_hash && keys.has(org.key_hash))
  const limits = keyLimits({
    balance,
    orgs: keyed.map((org) => ({
      org: org.id, usage: toMicros(keys.get(org.key_hash!)!.usage), lastHour: lastHour.get(org.id) ?? 0,
      active: Boolean(org.active_at && org.active_at.getTime() > hourAgo),
    })),
  })
  for (const org of keyed) {
    const key = keys.get(org.key_hash!)!
    const off = org.disabled || balance <= 0
    const limit = toUsd(limits.get(org.id)!)
    if (off !== key.disabled || Math.abs((key.limit ?? 0) - limit) >= 0.000001) await deps.openrouter.patch(org.key_hash!, { limit, disabled: off })
    if (off) await machines.pause({ org: org.id, why: 'credits' })
  }
  return balance
}

export const sync = {
  async all(): Promise<void> {
    const keys = new Map((await deps.openrouter.list(`openhut:${config.env}:`)).map((key) => [key.hash, key]))
    const orgs = await liveOrgs()
    await bookUsage({ orgs, keys })
    for (const owner of new Set(orgs.map((org) => org.owner_id))) await applyLimits({ owner, keys })
    await record({ kind: 'sync_ok' })
  },

  async org(org: string): Promise<number> {
    const row = await db.selectFrom('org').select(['owner_id']).where('id', '=', org).executeTakeFirstOrThrow()
    const orgs = await liveOrgs(row.owner_id)
    const keys = new Map<string, OpenRouterKey>()
    for (const each of orgs) if (each.key_hash) keys.set(each.key_hash, await deps.openrouter.get(each.key_hash))
    await bookUsage({ orgs: orgs.filter((each) => each.id === org), keys })
    return applyLimits({ owner: row.owner_id, keys })
  },

  async turnEnded({ org, agent, usd }: { org: string; agent?: { id: string; name: string }; usd?: number }): Promise<void> {
    const now = deps.now()
    await db.updateTable('org').set({ active_at: now }).where('id', '=', org).execute()
    await db.updateTable('machine').set({ last_turn_at: now }).where('org_id', '=', org).execute()
    if (agent) await ledger.agentTurn({ org, agent: agent.id, name: agent.name, micros: toMicros(usd ?? 0), now })
    await sync.org(org)
  },

  async refused(org: string): Promise<{ retry: boolean; balance: number }> {
    await db.updateTable('org').set({ active_at: deps.now() }).where('id', '=', org).execute()
    const balance = await sync.org(org)
    return { retry: balance > 0, balance }
  },
}
