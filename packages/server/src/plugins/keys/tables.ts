import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists agent_key (
    id text primary key, agent_id text not null references agent(id) on delete cascade, name text not null, hosts text not null,
    placement text not null default 'header', header text not null,
    value text not null, created_at timestamptz not null default now(), used_at timestamptz, unique (agent_id, name))`.execute(db)
  await sql`alter table agent_key add column if not exists placement text not null default 'header'`.execute(db)
}
