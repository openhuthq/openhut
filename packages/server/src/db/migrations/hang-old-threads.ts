import type { ChatMessage, ThreadOrigin } from '@openhut/common/threads/thread.ts'
import { query } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { threadService } from '../../server/threads/thread-service.ts'

type Old = { org_id: string; id: string; agent_id: string; title: string; origin: string; created_at: Date; first: string }

const metaOf = (message: ChatMessage): Record<string, unknown> => (message.metadata ?? {}) as Record<string, unknown>

export async function hangOldThreads(): Promise<void> {
  const emptied = await query(`delete from thread t where t.root_id is null and (t.key is null or t.key <> 'main' and t.key not like 'main:%' and t.key not like 'run:%') and not exists (select 1 from routine r where position(t.id in r.origin) > 0)
    and not exists (select 1 from message m where m.org_id = t.org_id and m.thread_id = t.id) and not exists (select 1 from delivery v where v.thread_id = t.id) and not exists (select 1 from delegation d where d.thread_id = t.id and d.coder is not null)`)
  const { rows } = await query<Old>(`select t.org_id, t.id, t.agent_id, t.title, t.origin, t.created_at,
      coalesce((select m.body from message m where m.org_id = t.org_id and m.thread_id = t.id order by m.id limit 1), '{}') as first
    from thread t where t.root_id is null and (t.key is null or t.key <> 'main' and t.key not like 'main:%' and t.key not like 'run:%')
      and not exists (select 1 from delegation d where d.thread_id = t.id and d.coder is not null)`)
  const notes = await query<{ id: string; body: string }>(`select m.id, m.body from message m join agent a on a.id = m.thread_id where m.body like '%"moved":"th\\_%'`)
  const moved = notes.rows.map((row) => ({ id: row.id, meta: metaOf(JSON.parse(row.body) as ChatMessage) }))
  const replies = new Map(moved.filter((each) => !each.meta.notice).map((each) => [each.meta.moved, each.id]))
  for (const each of moved.filter(({ meta }) => meta.notice)) await query('delete from message where id = $1', [each.id])
  for (const row of rows) {
    const rootId = replies.get(row.id) ?? await writeRoot(row)
    await query('update thread set root_id = $1 where id = $2', [rootId, row.id])
  }
  const links = await query('delete from delegation where coder is null')
  if (rows.length || emptied.changed || links.changed) log.info({ event: 'db.old_threads_hung', hung: rows.length, emptied: emptied.changed, links: links.changed })
}

async function writeRoot(row: Old): Promise<string> {
  const id = threadService.inboundId({ threadId: row.id, at: new Date(row.created_at), ref: 'root' })
  const first = JSON.parse(row.first) as Partial<ChatMessage>
  const { author, personId, wake, asked, call, source } = metaOf(first as ChatMessage)
  const { platform, label } = JSON.parse(row.origin) as ThreadOrigin
  const person = first.role === 'user' && !wake && !asked && !call && !source
  const body = {
    id, role: 'user', parts: person ? first.parts : [{ type: 'text', text: row.title }],
    metadata: { ...person && { author, personId }, ...!(person && platform === 'app') && { via: threadService.viaOf({ platform, label, title: row.title }) }, to: [], overheard: true },
  }
  await query('insert into message (org_id, id, thread_id, body, created_at) values ($1, $2, $3, $4, $5) on conflict (id) do nothing', [row.org_id, id, row.agent_id, JSON.stringify(body), row.created_at])
  return id
}
