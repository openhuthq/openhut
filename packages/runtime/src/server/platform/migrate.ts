import { sql, type RawBuilder } from 'kysely'
import { db } from './db.ts'

const STEPS: RawBuilder<unknown>[] = [
  sql`create table if not exists model_login (
    member_id text not null references member(id), provider text not null check (provider in ('claude', 'codex')), secret text not null,
    created_at timestamptz not null default now(), primary key (member_id, provider))`,
  sql`create table if not exists credits_ok (thread_id text primary key, member_id text, created_at timestamptz not null default now())`,
]

export async function migrateAtBoot(): Promise<void> {
  for (const step of STEPS) await step.execute(db)
}
