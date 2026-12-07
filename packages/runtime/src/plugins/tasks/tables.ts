import { sql, type Kysely } from 'kysely'
import { TaskPrState, TaskState } from '@openhut/common/tasks.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { allowOnly } from '../../server/platform/db.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists task (
    id text primary key, agent_id text not null references agent(id) on delete cascade, title text not null, details text,
    state text not null default 'todo', blocked_on text, origin text, thread_id text, origin_label text not null, steps jsonb not null default '[]',
    created_at timestamptz not null default now(), updated_at timestamptz not null default now(), closed_at timestamptz)`.execute(db)
  await sql`create index if not exists task_agent on task (agent_id, updated_at desc)`.execute(db)
  await allowOnly({ table: 'task', column: 'state', values: TaskState.options })
  await sql`create table if not exists task_pr (
    task_id text not null references task(id) on delete cascade, url text not null, repo text not null, number integer not null, title text,
    state text not null default 'open', checks text, head text, etag text, fails integer not null default 0, checked_at timestamptz, merged_at timestamptz,
    created_at timestamptz not null default now(), primary key (task_id, url))`.execute(db)
  await allowOnly({ table: 'task_pr', column: 'state', values: TaskPrState.options })
  await sql`create table if not exists task_issue (
    task_id text not null references task(id) on delete cascade, url text not null, key text not null, title text, state text,
    created_at timestamptz not null default now(), primary key (task_id, url))`.execute(db)
  await sql`create table if not exists task_activity (
    id text primary key, task_id text not null references task(id) on delete cascade, kind text not null, by_kind text not null, by_id text, by_name text not null,
    text text, state text, pr_number integer, pr_event text, told boolean not null default true, created_at timestamptz not null default now())`.execute(db)
  await sql`create index if not exists task_activity_task on task_activity (task_id, created_at)`.execute(db)
  await sql`create table if not exists task_ask (
    ask_id text primary key references ask(id) on delete cascade, task_id text not null references task(id) on delete cascade, answered boolean not null default false)`.execute(db)
}
