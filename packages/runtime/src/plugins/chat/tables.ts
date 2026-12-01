import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists chat_thread (
    id text primary key, agent_id text not null references agent(id) on delete cascade, key text, title text not null,
    origin text not null, channel text not null default 'web', place text, archived_at timestamptz, created_at timestamptz not null default now(), unique (agent_id, key))`.execute(db)
  await sql`alter table agent add column if not exists notify text`.execute(db)
  await sql`create table if not exists thread_turn (id text primary key, thread_id text not null, created_at timestamptz not null default now())`.execute(db)
  await sql`alter table thread_turn add column if not exists agent_id text`.execute(db)
  await sql`update chat_thread set key = key || ':' || id where key is not null and exists (select 1 from chat_thread other where other.key = chat_thread.key and (other.created_at, other.id) < (chat_thread.created_at, chat_thread.id))`.execute(db)
  await sql`create unique index if not exists chat_thread_key on chat_thread (key) where key is not null`.execute(db)
  await sql`alter table agent add column if not exists summary text not null default ''`.execute(db)
  await sql`alter table agent add column if not exists profile text`.execute(db)
  await sql`alter table agent add column if not exists featured boolean not null default false`.execute(db)
  await sql`alter table agent add column if not exists harness text not null default 'hermes'`.execute(db)
  await sql`alter table chat_thread add column if not exists title_by text not null default 'auto'`.execute(db)
  await sql`create table if not exists thread_member (
    thread_id text not null, email text not null, joined_at timestamptz, seen_at timestamptz, archived_at timestamptz, mentioned_at timestamptz, primary key (thread_id, email))`.execute(db)
  await sql`create table if not exists thread_chunk (turn_id text not null references thread_turn(id) on delete cascade, seq integer not null, chunk jsonb not null, primary key (turn_id, seq))`.execute(db)
}
