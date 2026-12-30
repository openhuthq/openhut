import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists routine (
    id text primary key, agent_id text not null references agent(id) on delete cascade, name text not null, origin text not null, plan text not null default '',
    at timestamptz, cron text, zone text, until timestamptz, next_run_at timestamptz, run_status text check (run_status in ('failed')), run_at timestamptz, run_text text,
    failures integer not null default 0, created_by text, created_at timestamptz not null default now())`.execute(db)
  await sql`create index if not exists routine_due on routine (next_run_at) where next_run_at is not null`.execute(db)
  await sql`create table if not exists webhook (
    id text primary key, agent_id text not null references agent(id) on delete cascade, name text not null, secret text not null,
    threads text not null default 'group' check (threads in ('group', 'each')), filter text, fingerprint text, thread text, card text,
    skipped integer not null default 0, last_at timestamptz, refused_at timestamptz, created_by text, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists delivery (
    id text primary key, webhook_id text not null references webhook(id) on delete cascade, agent_id text not null, fingerprint text not null, group_key text,
    text text not null, sample text, seen integer not null default 1, thread_id text, message_id text, last_at timestamptz, created_at timestamptz not null default now(),
    unique (webhook_id, fingerprint))`.execute(db)
  await sql`create table if not exists webhook_thread (webhook_id text not null references webhook(id) on delete cascade, group_key text not null, thread_id text not null, primary key (webhook_id, group_key))`.execute(db)
}
