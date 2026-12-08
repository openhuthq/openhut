import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { Kysely, PGliteDialect, sql, type Selectable } from 'kysely'
import { config } from './config.ts'
import type { Database } from './db-schema.ts'
import { HttpError } from './http-error.ts'
import { HOME_ORG, orgScope } from './org-scope.ts'
import { upgrade } from './upgrade.ts'

const ID = /^[a-z]+_[a-z0-9]{8}$/

mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })

const DIR = `${config.dataDir}/pglite`
export const DB_TEMPLATE = join(config.installDir, 'pglite-template.tar.gz')
export const pglite = await PGlite.create(DIR, !existsSync(DIR) && existsSync(DB_TEMPLATE) ? { loadDataDir: new Blob([readFileSync(DB_TEMPLATE)]) } : {})
export const db = new Kysely<Database>({ dialect: new PGliteDialect({ pglite }), plugins: [orgScope.plugin] })

await upgrade.backUp(pglite)
await upgrade.setAsideLegacy(pglite)

await orgScope.everywhere(() => sql`create table if not exists setting (
  org_id text not null default ${sql.lit(HOME_ORG)}, name text not null, value text not null, primary key (org_id, name))`.execute(db))
await upgrade.copyLegacySettings(pglite)

export async function findRow<T extends 'agent' | 'channel' | 'connection_access'>({ table, id, missing }: { table: T; id: string; missing: string }): Promise<Selectable<Database[T]>> {
  const [row] = ID.test(id) ? (await sql<Selectable<Database[T]>>`select * from ${sql.table(table)} where id = ${id} and org_id = ${orgScope.current()}`.execute(db)).rows : []
  if (!row) throw new HttpError(404, missing)
  return row
}

export const isUniqueViolation = (err: unknown): boolean => typeof err === 'object' && err !== null && 'code' in err && err.code === '23505'

export const migrate = (): Promise<void> => orgScope.everywhere(async () => {
  await addOrgIds()
  await sql`create table if not exists org (id text primary key, slug text unique not null, name text not null default '', created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists account (
    id text primary key, email text unique not null, name text not null default '', picture text, pass text, google_sub text unique,
    approved_at timestamptz, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists member (
    org_id text not null default ${sql.lit(HOME_ORG)}, id text primary key, account_id text not null references account(id),
    role text not null check (role in ('owner', 'admin', 'member')), created_at timestamptz not null default now(), removed_at timestamptz)`.execute(db)
  await sql`create unique index if not exists member_account on member (org_id, account_id) where removed_at is null`.execute(db)
  await sql`create unique index if not exists member_owner on member (org_id) where role = 'owner'`.execute(db)
  await sql`create table if not exists session (
    id text primary key, token_hash text unique not null, account_id text not null references account(id), device text,
    expires_at timestamptz not null, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists code (
    org_id text not null default ${sql.lit(HOME_ORG)}, id text primary key,
    kind text not null check (kind in ('invite', 'password_reset', 'phone', 'telegram', 'oauth', 'github_install')),
    token_hash text unique, member_id text references member(id), data text not null default '{}', expires_at timestamptz not null,
    created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists computer (
    id text primary key, name text not null, token_hash text unique not null, expires_at timestamptz, version text, gvisor boolean,
    update_error text, seen_at timestamptz, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists agent (
    id text primary key, name text not null, owner_id text not null references member(id), instructions text not null,
    summary text not null default '', face text, profile text, featured boolean not null default false,
    model text not null default 'claude:sonnet', fallback_model text, helper_models text not null default '{}', harness text not null default 'hermes',
    runs_on text, net integer unique not null check (net between 1 and 250), code_execution boolean not null default true,
    web_browser boolean not null default false, shared boolean not null default false, auto_archive_days integer default 1,
    awake boolean not null default false, channel_key text not null, token_epoch integer not null default 0,
    compute_usd real not null default 0, last_active_at timestamptz, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists avatar (
    agent_id text not null references agent(id) on delete cascade, platform text not null check (platform in ('github', 'discord')),
    sha256 text, png text, url text, nick boolean not null default false, primary key (agent_id, platform))`.execute(db)
  await sql`create table if not exists agent_access (
    agent_id text not null references agent(id) on delete cascade, member_id text not null references member(id) on delete cascade,
    kind text not null check (kind in ('use', 'sidebar')), primary key (agent_id, member_id, kind))`.execute(db)
  await sql`create table if not exists message (
    id text primary key, thread_id text not null, body text not null, session text, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists template (
    id text primary key, agent_id text not null unique, name text not null, face text, summary text not null, instructions text not null,
    apps text[] not null default '{}', shared_by text not null, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists agent_skill (
    agent_id text not null references agent(id) on delete cascade, path text not null, body text not null,
    built_in boolean not null default false, edited boolean not null default false, updated_at timestamptz not null default now(), primary key (agent_id, path))`.execute(db)
  await sql`create table if not exists agent_memory (
    agent_id text not null references agent(id) on delete cascade, target text not null, body text, edited boolean not null default false,
    updated_at timestamptz not null default now(), primary key (agent_id, target))`.execute(db)
  await sql`create table if not exists chat_file (
    agent_id text not null references agent(id) on delete cascade, name text not null, media_type text not null, body bytea not null,
    staged boolean not null default false, created_at timestamptz not null default now(), primary key (agent_id, name))`.execute(db)
  await sql`create table if not exists acp_session (
    agent_id text not null references agent(id) on delete cascade, harness text not null, key text not null, session text not null,
    updated_at timestamptz not null default now(), primary key (agent_id, harness, key))`.execute(db)
  const { plugins } = await import('../../core/plugins.ts')
  for (const plugin of plugins()) await plugin.migrate?.(db)
  await addOrgIds()
  await sql`create index if not exists message_by_thread on message (org_id, thread_id, id)`.execute(db)
  if (orgScope.single) await sql`insert into org (id, slug) values (${HOME_ORG}, 'home') on conflict do nothing`.execute(db)
  for (const row of (await sql<{ id: string; slug: string }>`select id, slug from org`.execute(db)).rows) orgScope.remember(row)
  await sql`create unique index if not exists chat_thread_org_key on thread (org_id, key) where key is not null`.execute(db)
  await upgrade.copyLegacy(pglite)
  await upgrade.syncSequences(pglite)
  upgrade.done()
})

async function addOrgIds(): Promise<void> {
  const { rows } = await sql<{ name: string }>`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not in ('org', 'account', 'session') and table_name not like 'chat_state%'`.execute(db)
  const unowned = (await sql`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'computer' and column_name = 'org_id'`.execute(db)).rows.length === 0
  for (const { name } of rows) await sql`alter table ${sql.table(name)} add column if not exists org_id text not null default ${sql.lit(HOME_ORG)}`.execute(db)
  if (unowned && rows.some((row) => row.name === 'computer')) await sql`update computer set org_id = owner.org_id from (select distinct on (runs_on) runs_on, org_id from agent where runs_on is not null) owner where owner.runs_on = computer.id`.execute(db)
}

export async function allowOnly({ table, column, values }: { table: string; column: string; values: readonly string[] }): Promise<void> {
  const name = `${table}_${column}_check`
  const { rows } = await sql<{ def: string }>`select pg_get_constraintdef(oid) as def from pg_constraint where conname = ${name} and conrelid = ${table}::regclass`.execute(db)
  const current = new Set([...(rows[0]?.def ?? '').matchAll(/'([^']*)'/g)].map((match) => match[1]))
  if (current.size === values.length && values.every((value) => current.has(value))) return
  await sql`alter table ${sql.table(table)} drop constraint if exists ${sql.id(name)}, add constraint ${sql.id(name)} check (${sql.ref(column)} in (${sql.join(values.map((value) => sql.lit(value)))}))`.execute(db)
}
