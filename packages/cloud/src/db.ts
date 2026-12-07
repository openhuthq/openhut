import { PGlite } from '@electric-sql/pglite'
import { Kysely, PGliteDialect, PostgresDialect, sql, type ColumnType, type Generated } from 'kysely'
import pg from 'pg'
import { config, rules } from './config.ts'

type Stamp = ColumnType<Date, Date | string | undefined, Date | string>
type MaybeStamp = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>
type Micros = ColumnType<string, number | bigint | string, number | bigint | string>

export type MachineState = 'asleep' | 'waking' | 'awake' | 'pausing' | 'updating'
export type LedgerKind = 'grant' | 'ai' | 'computer'

export type Database = {
  person: { id: string; email: string; name: string | null; google_sub: string | null; approved: Generated<boolean>; created_at: Generated<Date> }
  session: { token_hash: string; person_id: string; expires_at: Stamp }
  org: {
    id: string; slug: string; name: string; owner_id: string; disabled: Generated<boolean>; deleted_at: MaybeStamp; created_at: Generated<Date>
    admin_token_sealed: string | null; admin_token_hash: string | null; key_hash: string | null; active_at: MaybeStamp
  }
  member: { org_id: string; email: string }
  machine: {
    org_id: string; box_id: string | null; url: string | null; secret_sealed: string; bootstrap_sealed: string | null; state: MachineState; state_at: Stamp
    idle_since: MaybeStamp; next_routine_at: MaybeStamp; last_turn_at: MaybeStamp; wake_error: string | null; starts_on: string | null
    starts: Generated<number>; version: string | null; snapshot_at: MaybeStamp; provisioned: Generated<boolean>; configured: Generated<boolean>; configure_pid: string | null; made_from: string | null; ever_ready: Generated<boolean>
    booked_ai: ColumnType<string, number | undefined, number>; booked_computer: ColumnType<string, number | undefined, number>
  }
  ledger: { id: Generated<string>; person_id: string; org_id: string | null; kind: LedgerKind; micros: Micros; note: string | null; by: string | null; idem: string | null; at: Generated<Date> }
  agent_usage: { org_id: string; agent_id: string; name: string; month: string; micros: Micros; turns: number }
  webhook: {
    id: Generated<string>; org_id: string; method: string; path: string; headers: ColumnType<Record<string, string>, string, string>; body: Uint8Array
    received_at: Generated<Date>; attempts: Generated<number>; next_at: Generated<Date>; delivered_at: MaybeStamp; dead_at: MaybeStamp; error: string | null
  }
  event: { id: Generated<string>; kind: string; org_id: string | null; ms: number | null; at: Generated<Date> }
  release: { version: string; snapshot: string; at: Generated<Date> }
  signing_key: { kid: string; private_sealed: string; created_at: Generated<Date> }
  oauth_code: { code_hash: string; person_id: string; org_id: string; redirect_uri: string; nonce: string | null; challenge: string | null; expires_at: Stamp }
}

const dialect = config.databaseUrl
  ? new PostgresDialect({ pool: new pg.Pool({ connectionString: config.databaseUrl, max: 10 }) })
  : new PGliteDialect({ pglite: await PGlite.create(config.dataDir) })

export const db = new Kysely<Database>({ dialect })
export type Db = Kysely<Database>

export async function migrate(): Promise<void> {
  await sql`create table if not exists person (id text primary key, email text not null unique, name text, google_sub text unique,
    approved boolean not null default false, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists session (token_hash text primary key, person_id text not null references person on delete cascade,
    expires_at timestamptz not null)`.execute(db)
  await sql`create table if not exists org (id text primary key, slug text not null unique, name text not null, owner_id text not null references person,
    disabled boolean not null default false, deleted_at timestamptz, created_at timestamptz not null default now(), admin_token_sealed text,
    admin_token_hash text unique, key_hash text, active_at timestamptz)`.execute(db)
  await sql`create table if not exists member (org_id text not null references org on delete cascade, email text not null, primary key (org_id, email))`.execute(db)
  await sql`create index if not exists member_by_email on member (email)`.execute(db)
  await sql`create table if not exists machine (org_id text primary key references org on delete cascade, box_id text unique, url text,
    secret_sealed text not null, bootstrap_sealed text, state text not null check (state in ('asleep', 'waking', 'awake', 'pausing', 'updating')),
    state_at timestamptz not null default now(), idle_since timestamptz, next_routine_at timestamptz, last_turn_at timestamptz, wake_error text,
    starts_on text, starts integer not null default 0, version text, snapshot_at timestamptz, provisioned boolean not null default false,
    booked_ai bigint not null default 0, booked_computer bigint not null default 0)`.execute(db)
  await sql`alter table machine add column if not exists configured boolean not null default false`.execute(db)
  await sql`alter table machine add column if not exists configure_pid text`.execute(db)
  await sql`alter table machine add column if not exists made_from text`.execute(db)
  await sql`alter table machine add column if not exists ever_ready boolean not null default false`.execute(db)
  await sql`update machine set ever_ready = true where provisioned and not ever_ready`.execute(db)
  await sql`update machine set made_from = version where made_from is null and not ever_ready and box_id is not null`.execute(db)
  await sql`create table if not exists ledger (id bigserial primary key, person_id text not null references person, org_id text references org,
    kind text not null check (kind in ('grant', 'ai', 'computer')), micros bigint not null check (micros >= 0), note text, by text, idem text unique,
    at timestamptz not null default now())`.execute(db)
  await sql`create index if not exists ledger_by_person on ledger (person_id, at)`.execute(db)
  await sql`create index if not exists ledger_by_org on ledger (org_id, at)`.execute(db)
  await sql`create table if not exists agent_usage (org_id text not null references org on delete cascade, agent_id text not null, name text not null,
    month text not null, micros bigint not null default 0, turns integer not null default 0, primary key (org_id, agent_id, month))`.execute(db)
  await sql`create table if not exists webhook (id bigserial primary key, org_id text not null references org on delete cascade, method text not null,
    path text not null, headers jsonb not null, body bytea not null, received_at timestamptz not null default now(), attempts integer not null default 0,
    next_at timestamptz not null default now(), delivered_at timestamptz, dead_at timestamptz, error text)`.execute(db)
  await sql`create index if not exists webhook_due on webhook (org_id, id) where delivered_at is null and dead_at is null`.execute(db)
  await sql`create table if not exists event (id bigserial primary key, kind text not null, org_id text, ms integer, at timestamptz not null default now())`.execute(db)
  await sql`create index if not exists event_by_kind on event (kind, at)`.execute(db)
  await sql`create table if not exists release (version text primary key, snapshot text not null, at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists signing_key (kid text primary key, private_sealed text not null, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists oauth_code (code_hash text primary key, person_id text not null references person on delete cascade,
    org_id text not null references org on delete cascade, redirect_uri text not null, nonce text, challenge text, expires_at timestamptz not null)`.execute(db)
  await sql`create or replace function welcome_grant() returns trigger language plpgsql as $$
    begin
      if new.approved and (tg_op = 'INSERT' or not old.approved) then
        insert into ledger (person_id, kind, micros, note, by, idem) values (new.id, 'grant', ${sql.raw(String(rules.welcomeMicros))}, 'Welcome credits', 'waitlist', 'welcome:' || new.id)
        on conflict (idem) do nothing;
      end if;
      return new;
    end $$`.execute(db)
  await sql`create or replace trigger person_approved after insert or update of approved on person for each row execute function welcome_grant()`.execute(db)
}

export async function record({ kind, org, ms }: { kind: string; org?: string | null; ms?: number }): Promise<void> {
  await db.insertInto('event').values({ kind, org_id: org ?? null, ms: ms ?? null }).execute()
}
