import { allowOnly } from '../../server/platform/db.ts'
import { ProgressState } from '@openhut/common/threads/progress.ts'
import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists thread (
    id text primary key, agent_id text not null references agent(id) on delete cascade, root_id text, key text, title text not null, title_by text not null default 'auto',
    progress_state text check (progress_state in ('working', 'needs_you', 'blocked', 'in_review', 'done')), waiting_on text, steps jsonb not null default '[]', progress_at timestamptz,
    origin text not null, channel text not null default 'web', place text, archived_at timestamptz, created_at timestamptz not null default now(), unique (agent_id, key))`.execute(db)
  await allowOnly({ table: 'thread', column: 'progress_state', values: ProgressState.options })
  await sql`alter table thread add column if not exists owner text`.execute(db)
  await sql`alter table thread add column if not exists root_id text`.execute(db)
  await sql`create unique index if not exists thread_root on thread (root_id)`.execute(db)
  await sql`create table if not exists turn (id text primary key, thread_id text not null, agent_id text, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists thread_member (
    thread_id text not null, email text not null, joined_at timestamptz, seen_at timestamptz, archived_at timestamptz, mentioned_at timestamptz, primary key (thread_id, email))`.execute(db)
  await sql`alter table thread_member add column if not exists snoozed_until timestamptz`.execute(db)
  await sql`create table if not exists thread_link (
    thread_id text not null references thread(id) on delete cascade, url text not null, kind text not null check (kind in ('pr', 'issue')), label text not null,
    repo text, number integer, title text, state text, checks text, head text, etag text, fails integer not null default 0, checked_at timestamptz, merged_at timestamptz,
    created_at timestamptz not null default now(), primary key (thread_id, url))`.execute(db)
  await sql`create table if not exists turn_chunk (turn_id text not null references turn(id) on delete cascade, seq integer not null, chunk jsonb not null, primary key (turn_id, seq))`.execute(db)
}
