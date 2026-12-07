import { sql } from 'kysely'
import { db } from './db.ts'

export const toMicros = (usd: number) => Math.round(usd * 1_000_000)
export const toUsd = (micros: number) => micros / 1_000_000

export type Statement = {
  balance: number; granted: number; ai: number; computer: number
  orgs: { id: string; slug: string; name: string; ai: number; computer: number; agents: { id: string; name: string; micros: number; turns: number }[] }[]
}

export const ledger = {
  async balance(person: string): Promise<number> {
    const row = await db.selectFrom('ledger')
      .select(sql<string>`coalesce(sum(case when kind = 'grant' then micros else -micros end), 0)`.as('balance'))
      .where('person_id', '=', person).executeTakeFirstOrThrow()
    return Number(row.balance)
  },

  async book({ org, kind, source, cumulative }: { org: string; kind: 'ai' | 'computer'; source: string; cumulative: number }): Promise<number> {
    return db.transaction().execute(async (tx) => {
      const column = kind === 'ai' ? 'booked_ai' : 'booked_computer'
      const row = await tx.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id')
        .select(['org.owner_id', `machine.${column} as booked`]).where('machine.org_id', '=', org).forUpdate().executeTakeFirst()
      if (!row) return 0
      const delta = cumulative - Number(row.booked)
      if (delta <= 0) return 0
      await tx.insertInto('ledger').values({ person_id: row.owner_id, org_id: org, kind, micros: delta, note: null, by: 'sync', idem: `${kind}:${org}:${source}:${cumulative}` })
        .onConflict((c) => c.column('idem').doNothing()).execute()
      await tx.updateTable('machine').set({ [column]: cumulative }).where('org_id', '=', org).execute()
      return delta
    })
  },

  async charge({ org, kind, micros, note, idem }: { org: string; kind: 'ai' | 'computer'; micros: number; note: string; idem: string }): Promise<void> {
    const owner = await db.selectFrom('org').select('owner_id').where('id', '=', org).executeTakeFirstOrThrow()
    await db.insertInto('ledger').values({ person_id: owner.owner_id, org_id: org, kind, micros, note, by: 'cloud', idem })
      .onConflict((c) => c.column('idem').doNothing()).execute()
  },

  async lastHour(person: string, now: Date): Promise<Map<string, number>> {
    const rows = await db.selectFrom('ledger').select(['org_id', sql<string>`sum(micros)`.as('micros')])
      .where('person_id', '=', person).where('kind', '=', 'ai').where('at', '>', new Date(now.getTime() - 3_600_000))
      .groupBy('org_id').execute()
    return new Map(rows.filter((row) => row.org_id).map((row) => [row.org_id!, Number(row.micros)]))
  },

  async agentTurn({ org, agent, name, micros, now }: { org: string; agent: string; name: string; micros: number; now: Date }): Promise<void> {
    const month = now.toISOString().slice(0, 7)
    await db.insertInto('agent_usage').values({ org_id: org, agent_id: agent, name, month, micros, turns: 1 })
      .onConflict((c) => c.columns(['org_id', 'agent_id', 'month']).doUpdateSet({
        name, micros: sql`agent_usage.micros + excluded.micros`, turns: sql`agent_usage.turns + 1`,
      })).execute()
  },

  async statement({ person, now }: { person: string; now: Date }): Promise<Statement> {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    const sums = await db.selectFrom('ledger').select([
      sql<string>`coalesce(sum(micros) filter (where kind = 'grant'), 0)`.as('granted'),
      sql<string>`coalesce(sum(micros) filter (where kind = 'ai'), 0)`.as('ai'),
      sql<string>`coalesce(sum(micros) filter (where kind = 'computer'), 0)`.as('computer'),
    ]).where('person_id', '=', person).executeTakeFirstOrThrow()
    const byOrg = await db.selectFrom('org').leftJoin('ledger', (join) => join.onRef('ledger.org_id', '=', 'org.id')
      .on('ledger.person_id', '=', person).on('ledger.at', '>=', month))
      .select(['org.id', 'org.slug', 'org.name',
        sql<string>`coalesce(sum(ledger.micros) filter (where ledger.kind = 'ai'), 0)`.as('ai'),
        sql<string>`coalesce(sum(ledger.micros) filter (where ledger.kind = 'computer'), 0)`.as('computer')])
      .where('org.owner_id', '=', person).where('org.deleted_at', 'is', null).groupBy(['org.id', 'org.slug', 'org.name']).orderBy('org.created_at').execute()
    const agents = await db.selectFrom('agent_usage').selectAll().where('month', '=', now.toISOString().slice(0, 7))
      .where('org_id', 'in', byOrg.length ? byOrg.map((org) => org.id) : ['']).orderBy('micros', 'desc').execute()
    const granted = Number(sums.granted)
    const ai = Number(sums.ai)
    const computer = Number(sums.computer)
    return {
      balance: granted - ai - computer, granted, ai, computer,
      orgs: byOrg.map((org) => ({
        id: org.id, slug: org.slug, name: org.name, ai: Number(org.ai), computer: Number(org.computer),
        agents: agents.filter((each) => each.org_id === org.id).map((each) => ({ id: each.agent_id, name: each.name, micros: Number(each.micros), turns: each.turns })),
      })),
    }
  },
}
