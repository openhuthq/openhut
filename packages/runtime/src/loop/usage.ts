import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openNodeSqliteDatabase } from '@earendil-works/pi-durable/storage/sqlite/node'
import { config } from '../server/platform/config.ts'
import { db } from '../server/platform/db.ts'
import { listCost, type ModelTokens } from './prices.ts'

export type Tokens = { input: number; output: number; cached: number; total: number }
export type ModelUsage = Tokens & { cost: number | null }

// Pi commits a cumulative usage document with each model response, including compaction.
// Use the latest revision for each visible conversation, without loading any chat content.
export async function modelUsage(visible: Set<string>): Promise<Map<string, ModelUsage>> {
  const totals = new Map<string, ModelUsage>()
  const path = join(config.dataDir, 'loop.sqlite')
  if (!visible.size || !existsSync(path)) return totals
  const sessions = await db.selectFrom('loop_session').select(['agent_id', 'session']).distinct().where('agent_id', 'in', [...visible]).execute()
  if (!sessions.length) return totals
  const source = await openNodeSqliteDatabase(path, { mode: 'read-only' })
  try {
    const rows = await source.all<ModelTokens & { agent: string; total: number }>(`
      select json_extract(s.value, '$.agent_id') as agent, substr(m.key, instr(m.key, '/') + 1) as model,
        sum(m.value ->> '$.input') as input, sum(m.value ->> '$.output') as output,
        sum(m.value ->> '$.cacheRead') as cacheRead, sum(m.value ->> '$.cacheWrite') as cacheWrite,
        sum(m.value ->> '$.totalTokens') as total
      from json_each(?) s
      join documents d on d.scope_kind = 'conversation' and d.kind = 'pi.usage'
        and d.owner_id = json_extract(s.value, '$.session') and d.retired_at is null
      join document_revisions r on r.document_id = d.id
        and r.seq = (select max(seq) from document_revisions where document_id = d.id)
      join json_each(r.content, '$.models') m
      group by agent, model`, JSON.stringify(sessions))
    for (const agent of new Set(rows.map((row) => row.agent))) {
      const used = rows.filter((row) => row.agent === agent)
      const sum = (of: (row: (typeof rows)[number]) => number) => used.reduce((all, row) => all + of(row), 0)
      totals.set(agent, { input: sum((row) => row.input), output: sum((row) => row.output), cached: sum((row) => row.cacheRead + row.cacheWrite), total: sum((row) => row.total), cost: await listCost(used) })
    }
    return totals
  } finally {
    await source.close()
  }
}
