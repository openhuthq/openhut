import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists artifact (
    id text primary key, agent_id text not null references agent(id) on delete cascade, created_by text not null, title text not null, titled boolean not null default false,
    access text not null default 'private' check (access in ('private', 'team', 'link')), people text[] not null default '{}',
    entry text not null default 'index.html', share_token text unique, ver integer not null default 1,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now())`.execute(db)
  await sql`alter table artifact add column if not exists live_port integer, add column if not exists preview_token text unique`.execute(db)
  await sql`create index if not exists artifact_agent on artifact (agent_id, updated_at desc)`.execute(db)
  await sql`create table if not exists artifact_file (
    artifact_id text not null references artifact(id) on delete cascade, path text not null, type text not null, key text, size integer, body bytea,
    from_ver integer not null default 1, to_ver integer)`.execute(db)
  await sql`alter table artifact_file drop constraint if exists artifact_file_pkey`.execute(db)
  await sql`alter table artifact_file add column if not exists key text, add column if not exists size integer, alter column body drop not null`.execute(db)
  await sql`create unique index if not exists artifact_file_at on artifact_file (artifact_id, path, from_ver)`.execute(db)
  await sql`create unique index if not exists artifact_file_now on artifact_file (artifact_id, path) where to_ver is null`.execute(db)
  await sql`create table if not exists artifact_version (
    artifact_id text not null references artifact(id) on delete cascade, ver integer not null, title text not null, note text not null default '',
    created_at timestamptz not null default now(), primary key (artifact_id, ver))`.execute(db)
}
