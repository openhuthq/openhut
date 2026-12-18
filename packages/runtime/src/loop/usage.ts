import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openNodeSqliteDatabase } from '@earendil-works/pi-durable/storage/sqlite/node'
import { config } from '../server/platform/config.ts'
import { db } from '../server/platform/db.ts'

export type Tokens = { input: number; output: number; cached: number; total: number }

// Pi commits a cumulative usage document with each model response, including compaction.
// Use the latest revision for each visible conversation, without loading any chat content.
export async function modelUsage(visible: Set<string>): Promise<Map<string, Tokens>> {
  const totals = new Map<string, Tokens>()
  const path = join(config.dataDir, 'loop.sqlite')
  if (!visible.size || !existsSync(path)) return totals
  const sessions = await db.selectFrom('loop_session').select(['agent_id', 'session']).distinct().where('agent_id', 'in', [...visible]).execute()
  if (!sessions.length) return totals
  const source = await openNodeSqliteDatabase(path, { mode: 'read-only' })
  try {
    const rows = await source.all<Tokens & { agent: string }>(`
      select json_extract(s.value, '$.agent_id') as agent,
        sum(m.value ->> '$.input') as input, sum(m.value ->> '$.output') as output,
        sum((m.value ->> '$.cacheRead') + (m.value ->> '$.cacheWrite')) as cached,
        sum(m.value ->> '$.totalTokens') as total
      from json_each(?) s
      join documents d on d.scope_kind = 'conversation' and d.kind = 'pi.usage'
        and d.owner_id = json_extract(s.value, '$.session') and d.retired_at is null
      join document_revisions r on r.document_id = d.id
        and r.seq = (select max(seq) from document_revisions where document_id = d.id)
      join json_each(r.content, '$.models') m
      group by agent`, JSON.stringify(sessions))
    for (const { agent, ...usage } of rows) totals.set(agent, usage)
    return totals
  } finally {
    await source.close()
  }
}
