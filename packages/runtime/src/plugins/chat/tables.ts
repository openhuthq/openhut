import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists thread (
    id text primary key, agent_id text not null references agent(id) on delete cascade, key text, title text not null, title_by text not null default 'auto',
    origin text not null, channel text not null default 'web', place text, archived_at timestamptz, created_at timestamptz not null default now(), unique (agent_id, key))`.execute(db)
  await sql`create table if not exists turn (id text primary key, thread_id text not null, agent_id text, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists thread_member (
    thread_id text not null, email text not null, joined_at timestamptz, seen_at timestamptz, archived_at timestamptz, mentioned_at timestamptz, primary key (thread_id, email))`.execute(db)
  await sql`create table if not exists turn_chunk (turn_id text not null references turn(id) on delete cascade, seq integer not null, chunk jsonb not null, primary key (turn_id, seq))`.execute(db)
}
