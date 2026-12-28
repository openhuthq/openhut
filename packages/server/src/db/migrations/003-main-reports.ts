import { replyOf } from '@openhut/common/threads/reply.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { query } from '../../server/platform/db.ts'
import { withoutPlumbing } from '../../server/threads/relay.ts'
import type { Migration } from './index.ts'

// Preserve only reports the old Main reader already displayed. The original
// task retains its log and files. Never replay an old prompt into the model.
export const mainReports: Migration = {
  id: '003-main-reports',
  async run() {
    const { rows } = await query<{ org_id: string; thread_id: string; task: string; id: string; body: string; created_at: Date }>(`
      select t.org_id, root.thread_id, t.id as task, r.id, r.body, r.created_at
      from thread t
      join message root on root.org_id = t.org_id and root.id = t.root_id
      join message copied on copied.org_id = t.org_id and copied.thread_id = t.id
        and copied.id = left(root.id, 13) || 'root' || t.id
      join message w on w.org_id = t.org_id and w.thread_id = t.id
      join message r on r.org_id = t.org_id and r.thread_id = t.id and r.body::json #>> '{metadata,answered}' = w.id
      where t.channel = 'web' and t.place is null and t.origin::json ->> 'platform' = 'app'
        and (root.thread_id = t.agent_id or exists (select 1 from thread saved where saved.id = root.thread_id
          and saved.agent_id = t.agent_id and saved.org_id = t.org_id and saved.key like 'main:%'))
        and root.body::json #>> '{metadata,silent}' is distinct from 'true'
        and copied.body::json ->> 'role' = 'user' and copied.body::json #>> '{metadata,overheard}' = 'true'
        and w.body::json ->> 'role' = 'user' and w.body::json #>> '{metadata,ref}' like 'coder:%'
        and w.body::json #>> '{metadata,wake}' = 'true' and w.body::json #>> '{metadata,silent}' = 'true'
        and r.body::json ->> 'role' = 'assistant' and r.body::json #>> '{metadata,wake}' = 'true'
        and r.body::json #>> '{metadata,silent}' is distinct from 'true'
        and r.body::json #>> '{metadata,notice}' is distinct from 'true'`)
    for (const row of rows) {
      const reply = withoutPlumbing(JSON.parse(row.body) as ChatMessage)
      const parts = replyOf(reply.parts).reply.filter(part => part.type !== 'reasoning' && part.type !== 'data-work')
      if (!parts.length) continue
      const id = row.id + '-main'
      const metadata = { mainWork: row.task, mainAnswers: [], taskId: row.task, fileThreadId: row.task }
      const body = JSON.stringify({ id, role: 'assistant', parts, metadata })
      await query('insert into message (org_id, thread_id, id, body, created_at) values ($1, $2, $3, $4, $5) on conflict (id) do nothing',
        [row.org_id, row.thread_id, id, body, row.created_at])
    }
  },
}
