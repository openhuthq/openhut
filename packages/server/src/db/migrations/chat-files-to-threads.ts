import { query } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'

export async function chatFilesToThreads(): Promise<void> {
  const { changed } = await query(`update chat_file f set thread_id = (
    select m.thread_id from message m
    where (m.thread_id = f.agent_id or m.thread_id in (select t.id from thread t where t.agent_id = f.agent_id))
      and position('/uploads/' || f.name || '"' in m.body) > 0
    order by m.id limit 1)
  where f.thread_id is null`)
  log.info({ event: 'db.chat_files_threaded', rows: changed })
}
