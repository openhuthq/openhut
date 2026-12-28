import { replyText } from '@openhut/common/threads/reply.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { query } from '../../server/platform/db.ts'
import { mainTurns } from '../../server/threads/main-work.ts'
import type { Migration } from './index.ts'

type Reply = { org_id: string; agent_id: string; task: string; root_id: string; thread_id: string; id: string; body: string; created_at: Date }

type Told = { id: string; about?: unknown; text: string }

async function toldIn({ org_id, agent_id }: Reply): Promise<Told[]> {
  const { rows } = await query<{ id: string; body: string }>(`
    select id, body from message m where org_id = $1 and body::json ->> 'role' = 'assistant' and body::json #>> '{metadata,silent}' is distinct from 'true'
      and (thread_id = $2 or thread_id in (select id from thread where org_id = $1 and agent_id = $2 and key like 'main:%'))`, [org_id, agent_id])
  return rows.map(({ id, body }) => {
    const { parts, metadata } = JSON.parse(body) as ChatMessage & { metadata?: { taskId?: unknown } }
    return { id, about: metadata?.taskId, text: replyText(parts).trim() }
  })
}

export const answersInMain: Migration = {
  id: '004-answers-in-main',
  async run() {
    await query('analyze message, thread, agent')
    const { rows } = await query<Reply>(`
      select * from (
        select distinct on (t.org_id, t.id) t.org_id, t.agent_id, t.id as task, root.id as root_id, root.thread_id, r.id, r.body, r.created_at
        from thread t
        join message root on root.org_id = t.org_id and root.id = t.root_id
        join message r on r.org_id = t.org_id and r.thread_id = t.id
        where t.channel = 'web' and t.place is null
          and (root.thread_id = t.agent_id or exists (select 1 from thread saved where saved.org_id = t.org_id and saved.id = root.thread_id and saved.agent_id = t.agent_id and saved.key like 'main:%'))
          and root.body::json #>> '{metadata,silent}' is distinct from 'true'
          and r.body::json ->> 'role' = 'assistant'
          and exists (select 1 from agent a where a.org_id = t.org_id and a.id = coalesce(r.body::json #>> '{metadata,agentId}', t.agent_id))
          and r.body::json #>> '{metadata,silent}' is distinct from 'true'
          and r.body::json #>> '{metadata,notice}' is distinct from 'true'
          and r.body::json #>> '{metadata,privateDraft}' is distinct from 'true'
        order by t.org_id, t.id, r.id desc
      ) last where created_at >= now() - interval '7 days' order by org_id, agent_id, id`)
    let chat = ''
    let told: Told[] = []
    for (const row of rows) {
      const key = `${row.org_id} ${row.agent_id}`
      if (key !== chat) [chat, told] = [key, await toldIn(row)]
      const reply = JSON.parse(row.body) as ChatMessage
      const text = replyText(reply.parts).trim()
      const copy = mainTurns.copyOf({ reply: { ...reply, id: row.id }, taskId: row.task, lead: row.agent_id })
      if (!copy || told.some(({ id, about, text: said }) => id.slice(0, 13) === row.id.slice(0, 13) || (id > row.id && about === row.task) || (id > row.root_id && (about ?? row.task) === row.task && !!text && said === text))) continue
      const body = JSON.stringify({ ...copy, metadata: { ...copy.metadata as object, wake: true, landed: Date.now() } })
      await query('insert into message (org_id, thread_id, id, body, created_at) values ($1, $2, $3, $4, $5) on conflict (id) do nothing', [row.org_id, row.thread_id, copy.id, body, row.created_at])
      told.push({ id: copy.id, about: row.task, text: replyText(copy.parts).trim() })
    }
    await query('alter table thread_member add column if not exists archived_at timestamptz')
    await query(`update thread t set progress_state = 'done', waiting_on = null
      where progress_state in ('working', 'needs_you', 'blocked') and exists (select 1 from thread a where a.org_id = t.org_id and coalesce(a.key, '') not like 'main:%'
        and (a.id = t.id or a.id in (select parent_id from delegation d where d.org_id = t.org_id and d.thread_id = t.id))
        and (a.archived_at is not null or exists (select 1 from thread_member m where m.org_id = a.org_id and m.thread_id = a.id and m.archived_at is not null)))`)
    await query('alter table thread_member drop column if exists archived_at, drop column if exists snoozed_until, drop column if exists joined_at')
    await query('alter table thread drop column if exists owner')
    await query('alter table delegation drop column if exists settled_at')
    await query('alter table agent drop column if exists auto_archive_days')
  },
}
