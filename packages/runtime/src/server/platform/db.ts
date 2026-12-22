import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { DEFAULT_SOUL } from '@openhut/common/bots/soul.ts'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { Kysely, PGliteDialect, PostgresDialect, sql, type Selectable } from 'kysely'
import pg from 'pg'
import { config } from './config.ts'
import type { Database } from './db-schema.ts'
import { HttpError, messageOf } from './http-error.ts'
import { HOME_ORG, orgScope } from './org-scope.ts'
import { log } from './events.ts'
import { upgrade } from './upgrade.ts'

const ID = /^[a-z]+_[a-z0-9]{8}$/

mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })

const DIR = `${config.dataDir}/pglite`
export const DB_TEMPLATE = join(config.installDir, 'pglite-template.tar.gz')
const INT8 = 20

const numberOf = (text: string): number | bigint => Number.isSafeInteger(Number(text)) ? Number(text) : BigInt(text)

export type Store = { kind: 'postgres'; pool: pg.Pool } | { kind: 'pglite'; pglite: PGlite }

async function open(): Promise<Store> {
  if (!config.databaseUrl) return { kind: 'pglite', pglite: await PGlite.create(DIR, !existsSync(DIR) && existsSync(DB_TEMPLATE) ? { loadDataDir: new Blob([readFileSync(DB_TEMPLATE)]) } : {}) }
  const types = { getTypeParser: ((oid: number, format?: 'text') => oid === INT8 ? numberOf : pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser }
  const pool = new pg.Pool({ connectionString: config.databaseUrl, types, max: 1, idleTimeoutMillis: 0 })
  pool.on('error', (err) => log.warn({ event: 'db.connection_lost', error: messageOf(err) }))
  return { kind: 'postgres', pool }
}

export const store = await open()
export const db = new Kysely<Database>({ dialect: store.kind === 'postgres' ? new PostgresDialect({ pool: store.pool }) : new PGliteDialect({ pglite: store.pglite }), plugins: [orgScope.plugin] })

export async function exec(text: string): Promise<void> {
  await (store.kind === 'postgres' ? store.pool.query(text) : store.pglite.exec(text))
}

export async function query<T extends object>(text: string, params?: unknown[]): Promise<{ rows: T[]; changed: number }> {
  if (store.kind === 'pglite') {
    const result = await store.pglite.query<T>(text, params)
    return { rows: result.rows, changed: result.affectedRows ?? 0 }
  }
  const result = await store.pool.query(text, params)
  return { rows: result.rows, changed: result.rowCount ?? 0 }
}

if (store.kind === 'pglite') await upgrade.backUp(store.pglite)

await orgScope.everywhere(() => sql`create table if not exists setting (
  org_id text not null default ${sql.lit(HOME_ORG)}, name text not null, value text not null, primary key (org_id, name))`.execute(db))

export async function findRow<T extends 'agent' | 'channel' | 'connection_access'>({ table, id, missing }: { table: T; id: string; missing: string }): Promise<Selectable<Database[T]>> {
  const [row] = ID.test(id) ? (await sql<Selectable<Database[T]>>`select * from ${sql.table(table)} where id = ${id} and org_id = ${orgScope.current()}`.execute(db)).rows : []
  if (!row) throw new HttpError(404, missing)
  return row
}

export const isUniqueViolation = (err: unknown): boolean => typeof err === 'object' && err !== null && 'code' in err && err.code === '23505'

export async function migrate(): Promise<void> {
  await import('../../core/plugins.ts')
  await exec('drop schema if exists wanted cascade; create schema wanted; set search_path to wanted')
  try { await createAll() } finally { await exec('set search_path to public') }
  const threadless = await lacksColumn({ table: 'chat_file', column: 'thread_id' })
  const unsent = await lacksColumn({ table: 'agent', column: 'compute_sent' })
  const unallocated = await lacksColumn({ table: 'agent', column: 'compute_billed' })
  await addMissingColumns()
  await exec('drop schema wanted cascade')
  await createAll()
  // Legacy meters may include time paid for before the team switched to compute credits.
  // Only attribute past charges when the meters reconcile with the team's balance.
  if (unallocated) await exec(`update agent set compute_billed = round(compute_usd::numeric, 6)
    where org_id in (select org.id from org join agent on agent.org_id = org.id
      group by org.id having sum(round(agent.compute_usd::numeric, 6)) = org.compute_used and org.compute_used > 0)`)
  if (unsent) await exec('update agent set compute_sent = compute_billed; update org set compute_out = true where compute_used >= compute_granted')
  if (threadless) await chatFilesToThreads()
  await shareComputers()
  await creditsOffModels()
  await opusOffRetired()
}

export async function opusOffRetired(): Promise<void> {
  const [old, now] = ['anthropic/claude-opus-5.5', 'anthropic/claude-opus-5.6']
  const bots = await query(`update agent set model = $2 where model = $1`, [`openrouter:${old}`, `openrouter:${now}`])
  const rows = await query(`update setting set value = replace(value, $1, $2)
    where name in ('default_model', 'provider_models_openrouter') and value like '%' || $1 || '%' and value not like '%' || $2 || '%'`, [old, now])
  if (!bots.changed && !rows.changed) return
  log.info({ event: 'db.opus_off_retired', agents: bots.changed, settings: rows.changed })
  const { settings } = await import('./settings.ts')
  await settings.reload()
}

export async function creditsOffModels(): Promise<void> {
  const managed = `org_id in (select org_id from setting where name = 'provider_label_openrouter')`
  const has = (name: string) => `exists (select 1 from setting where setting.org_id = agent.org_id and name = '${name}')`
  const bots = await query(`update agent set model = case
    when ${has('seat_token')} then 'claude:sonnet'
    when ${has('codex_tokens')} then 'codex:gpt-6.3-astra'
    when not (${managed}) and ${has('provider_key_openrouter')} and exists (
      select 1 from setting s, jsonb_array_elements(s.value::jsonb->'models') m
      where s.org_id = agent.org_id and s.name = 'provider_models_openrouter'
        and m->>'id' = substr(agent.model, 9) and m->>'on' = 'true'
    ) then 'openrouter:' || substr(model, 9)
    else 'claude:sonnet' end where model like 'credits:%' or (model like 'openrouter:%' and ${managed})`)
  const rows = await query(`delete from setting where name like 'provider_%_credits'
    or (name = 'default_model' and value like 'credits:%') or (name = 'voice_provider' and value = 'credits')
    or (${managed} and (name in ('provider_key_openrouter', 'provider_models_openrouter', 'provider_label_openrouter')
      or (name = 'default_model' and value like 'openrouter:%') or (name = 'voice_provider' and value = 'openrouter')))`)
  if (!bots.changed && !rows.changed) return
  log.info({ event: 'db.credits_off_models', agents: bots.changed, settings: rows.changed })
  const { settings } = await import('./settings.ts')
  await settings.reload()
}

async function lacksColumn({ table, column }: { table: string; column: string }): Promise<boolean> {
  const { rows } = await query<{ has_table: boolean; has_column: boolean }>(`select
    exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = $1) as has_table,
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2) as has_column`, [table, column])
  const [found] = rows
  return found.has_table && !found.has_column
}

export async function chatFilesToThreads(): Promise<void> {
  const { changed } = await query(`update chat_file f set thread_id = (
    select m.thread_id from message m
    where (m.thread_id = f.agent_id or m.thread_id in (select t.id from thread t where t.agent_id = f.agent_id))
      and position('/uploads/' || f.name || '"' in m.body) > 0
    order by m.id limit 1)
  where f.thread_id is null`)
  log.info({ event: 'db.chat_files_threaded', rows: changed })
}

async function addMissingColumns(): Promise<void> {
  const { rows } = await query<{ table_name: string; column_name: string; type: string; column_default: string | null; is_nullable: string }>(`
    select c.table_name, c.column_name, format_type(a.atttypid, a.atttypmod) as type, c.column_default, c.is_nullable
    from information_schema.columns c
    join pg_attribute a on a.attrelid = format('wanted.%I', c.table_name)::regclass and a.attname = c.column_name
    where c.table_schema = 'wanted'
      and exists (select 1 from information_schema.tables t where t.table_schema = 'public' and t.table_name = c.table_name)
      and not exists (select 1 from information_schema.columns p where p.table_schema = 'public' and p.table_name = c.table_name and p.column_name = c.column_name)
    order by c.table_name, c.ordinal_position`)
  for (const column of rows) {
    if (column.column_default?.startsWith('nextval(')) throw new Error(`${column.table_name}.${column.column_name} is a new serial column on an existing table; add it with its own migration`)
    await exec(`alter table public.${quote(column.table_name)} add column ${quote(column.column_name)} ${column.type}${column.column_default ? ` default ${column.column_default}` : ''}${column.is_nullable === 'NO' ? ' not null' : ''}`)
    log.info({ event: 'db.column_added', table: column.table_name, column: column.column_name })
  }
}

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`

const createAll = (): Promise<void> => orgScope.everywhere(async () => {
  await addOrgIds()
  await sql`create table if not exists org (id text primary key, slug text unique not null, name text not null default '',
    needs_model boolean not null default false, compute_granted numeric, compute_used numeric not null default 0, compute_out boolean not null default false, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists account (
    id text primary key, email text unique not null, name text not null default '', picture text, email_verified boolean not null default false,
    two_factor_enabled boolean not null default false, approved_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists member (
    org_id text not null default ${sql.lit(HOME_ORG)}, id text primary key, account_id text not null references account(id),
    role text not null check (role in ('owner', 'admin', 'member')), created_at timestamptz not null default now(), removed_at timestamptz)`.execute(db)
  await sql`create unique index if not exists member_account on member (org_id, account_id) where removed_at is null`.execute(db)
  await sql`create unique index if not exists member_owner on member (org_id) where role = 'owner'`.execute(db)
  await sql`create table if not exists session (
    id text primary key, token text, token_hash text unique, account_id text not null references account(id) on delete cascade, device text,
    ip_address text, user_agent text, expires_at timestamptz not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`.execute(db)
  await sql`create unique index if not exists session_token on session (token)`.execute(db)
  await sql`create table if not exists auth_account (
    id text primary key, account_id text not null, provider_id text not null, user_id text not null references account(id) on delete cascade,
    access_token text, refresh_token text, id_token text, access_token_expires_at timestamptz, refresh_token_expires_at timestamptz, scope text, password text,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (provider_id, account_id))`.execute(db)
  await sql`create table if not exists auth_verification (
    id text primary key, identifier text not null, value text not null, expires_at timestamptz not null,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now())`.execute(db)
  await sql`create index if not exists auth_verification_identifier on auth_verification (identifier)`.execute(db)
  await sql`create table if not exists two_factor (
    id text primary key, secret text not null, backup_codes text not null, user_id text not null references account(id) on delete cascade,
    verified boolean not null default true, failed_verification_count integer not null default 0, locked_until timestamptz)`.execute(db)
  await moveSignIns()
  await sql`create table if not exists code (
    org_id text not null default ${sql.lit(HOME_ORG)}, id text primary key,
    kind text not null check (kind in ('invite', 'password_reset', 'phone', 'telegram', 'oauth', 'github_install')),
    token_hash text unique, member_id text references member(id), data text not null default '{}', expires_at timestamptz not null,
    created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists agent (
    id text primary key, name text not null, owner_id text not null references member(id), instructions text not null, soul text not null default '', effort text not null default 'medium',
    summary text not null default '', face text, profile text, featured boolean not null default false,
    model text not null default 'claude:sonnet', fallback_model text, helper_models text not null default '{}',
    net integer unique not null check (net between 1 and 250), code_execution boolean not null default true,
    web_browser boolean not null default false, coders text[] not null default '{}', shared boolean not null default false, auto_archive_days integer default 1,
    awake boolean not null default false, channel_key text not null, token_epoch integer not null default 0,
    compute_usd real not null default 0, compute_seconds integer, compute_billed numeric not null default 0,
    compute_sent numeric not null default 0, compute_box text, compute_before_usd real not null default 0, compute_before_seconds integer not null default 0, last_active_at timestamptz, created_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists event (
    id text primary key, name text not null, properties jsonb not null default '{}', created_at timestamptz not null, sent_at timestamptz)`.execute(db)
  await sql`create table if not exists team_computer (
    id text primary key, name text not null, address text not null, cpus integer, memory_gb integer, created_at timestamptz not null default now(),
    last_used_at timestamptz, failed_at timestamptz, failed_agent text)`.execute(db)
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
  await sql`create table if not exists memory (
    agent_id text primary key references agent(id) on delete cascade, entries text[] not null default '{}', updated_at timestamptz not null default now())`.execute(db)
  await sql`create table if not exists chat_file (
    agent_id text not null references agent(id) on delete cascade, name text not null, media_type text not null, body bytea, size integer, md5 text,
    staged boolean not null default false, thread_id text, kind text not null default 'upload', path text, message_id text,
    created_at timestamptz not null default now(), primary key (agent_id, name))`.execute(db)
  await sql`alter table chat_file alter column body drop not null`.execute(db)
  await sql`create index if not exists chat_file_by_thread on chat_file (agent_id, thread_id, path)`.execute(db)
  await sql`create table if not exists loop_session (
    agent_id text not null references agent(id) on delete cascade, key text not null, session text not null,
    updated_at timestamptz not null default now(), primary key (agent_id, key))`.execute(db)
  const { plugins } = await import('../../core/plugins.ts')
  for (const plugin of plugins()) await plugin.migrate?.(db)
  await addOrgIds()
  await dropRetired()
  await sql`create unique index if not exists team_computer_address on team_computer (org_id, address)`.execute(db)
  await sql`create index if not exists event_by_time on event (org_id, created_at)`.execute(db)
  await sql`create index if not exists message_by_thread on message (org_id, thread_id, id)`.execute(db)
  if (orgScope.single) await sql`insert into org (id, slug) values (${HOME_ORG}, 'home') on conflict do nothing`.execute(db)
  for (const row of (await sql<{ id: string; slug: string }>`select id, slug from org`.execute(db)).rows) orgScope.remember(row)
  await sql`create unique index if not exists chat_thread_org_key on thread (org_id, key) where key is not null`.execute(db)
  await upgrade.syncSequences(exec)
  if (store.kind === 'pglite') upgrade.done()
})

async function addOrgIds(): Promise<void> {
  const { rows } = await sql<{ name: string }>`select table_name as name from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE' and table_name not in ('org', 'account', 'session', 'auth_account', 'auth_verification', 'two_factor') and table_name not like 'chat_state%' and table_name <> 'file_blob'`.execute(db)
  for (const { name } of rows) await sql`alter table ${sql.table(name)} add column if not exists org_id text not null default ${sql.lit(HOME_ORG)}`.execute(db)
}

async function moveSignIns(): Promise<void> {
  const columns = (await sql<{ name: string }>`select column_name as name from information_schema.columns where table_schema = current_schema() and table_name = 'account' and column_name in ('pass', 'google_sub')`.execute(db)).rows.map(({ name }) => name)
  if (columns.includes('pass')) await sql`insert into auth_account (id, account_id, provider_id, user_id, password) select 'aac_' || substr(md5(id || 'pw'), 1, 8), id, 'credential', id, pass from account where pass is not null on conflict do nothing`.execute(db)
  if (columns.includes('google_sub')) await sql`insert into auth_account (id, account_id, provider_id, user_id) select 'aac_' || substr(md5(id || 'g'), 1, 8), google_sub, 'google', id from account where google_sub is not null on conflict do nothing`.execute(db)
  if (columns.length) await exec('update account set email_verified = true; alter table account drop column if exists pass, drop column if exists google_sub; alter table session alter column token_hash drop not null')
}

async function dropRetired(): Promise<void> {
  if ((await sql`select 1 from information_schema.tables where table_schema = current_schema() and table_name = 'acp_session'`.execute(db)).rows.length) {
    await sql`insert into loop_session (org_id, agent_id, key, session, updated_at) select org_id, agent_id, key, session, updated_at from acp_session where harness = 'pi' on conflict do nothing`.execute(db)
    await sql`drop table acp_session`.execute(db)
  }
  await exec('drop table if exists computer; alter table agent drop column if exists runs_on, drop column if exists harness')
  await oneMemoryList()
  await exec("alter table agent add column if not exists coders text[] not null default '{}', add column if not exists computer_id text")
  await sql`update agent set soul = ${DEFAULT_SOUL} where soul = ''`.execute(db)
}

async function shareComputers(): Promise<void> {
  if (await lacksColumn({ table: 'agent', column: 'ssh' })) return
  await sql`insert into team_computer (org_id, id, name, address) select org_id, 'cmp_' || substr(md5(org_id || ssh), 1, 8), split_part(ssh, '@', 2), ssh from agent where ssh is not null group by org_id, ssh on conflict do nothing`.execute(db)
  await sql`update agent set computer_id = team_computer.id from team_computer where agent.ssh is not null and agent.computer_id is null and team_computer.org_id = agent.org_id and team_computer.address = agent.ssh`.execute(db)
  await exec('alter table agent drop column ssh')
}

async function oneMemoryList(): Promise<void> {
  if (!(await sql`select 1 from information_schema.tables where table_schema = current_schema() and table_name = 'agent_memory'`.execute(db)).rows.length) return
  const { rows } = await sql<{ org_id: string; agent_id: string; target: string; body: string | null }>`select org_id, agent_id, target, body from agent_memory order by agent_id, target desc`.execute(db)
  const lists = new Map<string, { org: string; entries: string[] }>()
  for (const row of rows) {
    const list = lists.get(row.agent_id) ?? { org: row.org_id, entries: [] }
    list.entries.push(...(row.body ?? '').split(/\n§\n/).map((entry) => entry.trim()).filter(Boolean))
    lists.set(row.agent_id, list)
  }
  for (const [botId, { org, entries }] of lists) await sql`insert into memory (org_id, agent_id, entries) values (${org}, ${botId}, ${entries}) on conflict do nothing`.execute(db)
  await sql`drop table agent_memory`.execute(db)
}

export async function allowOnly({ table, column, values }: { table: string; column: string; values: readonly string[] }): Promise<void> {
  const name = `${table}_${column}_check`
  const { rows } = await sql<{ def: string }>`select pg_get_constraintdef(oid) as def from pg_constraint where conname = ${name} and conrelid = ${table}::regclass`.execute(db)
  const current = new Set([...(rows[0]?.def ?? '').matchAll(/'([^']*)'/g)].map((match) => match[1]))
  if (current.size === values.length && values.every((value) => current.has(value))) return
  await sql`alter table ${sql.table(table)} drop constraint if exists ${sql.id(name)}, add constraint ${sql.id(name)} check (${sql.ref(column)} in (${sql.join(values.map((value) => sql.lit(value)))}))`.execute(db)
}
