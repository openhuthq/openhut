import { sql, type RawBuilder } from 'kysely'
import { db } from './db.ts'

const STEPS: RawBuilder<unknown>[] = [
  sql`alter table chat_thread add column if not exists archived_at timestamptz`,
  sql`alter table agent add column if not exists awake boolean not null default false`,
  sql`alter table agent add column if not exists last_active_at timestamptz`,
  sql`create table if not exists subscription (
    person_id text not null references person(id), provider text not null check (provider in ('claude', 'codex')), secret text not null,
    created_at timestamptz not null default now(), primary key (person_id, provider))`,
  sql`alter table inbox_source add column if not exists created_by text`,
  sql`create table if not exists credit_consent (thread_id text primary key, person_id text, created_at timestamptz not null default now())`,
]

export async function migrateAtBoot(): Promise<void> {
  for (const step of STEPS) await step.execute(db)
}
