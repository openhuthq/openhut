import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PGlite } from '@electric-sql/pglite'
import { config } from './config.ts'
import { log } from './events.ts'
import { HOME_ORG } from './org-scope.ts'

const BACKUPS = join(config.dataDir, 'backups')
const VERSION_FILE = join(config.dataDir, 'pglite.version')
const KEEP = 2

export const upgrade = {
  async backUp(pglite: PGlite): Promise<void> {
    const last = existsSync(VERSION_FILE) ? readFileSync(VERSION_FILE, 'utf8').trim() : 'before-versions'
    if (last === config.build || !await hasTables(pglite)) return
    mkdirSync(BACKUPS, { recursive: true, mode: 0o700 })
    const file = join(BACKUPS, `pglite-${last}.tar.gz`)
    writeFileSync(file, Buffer.from(await (await pglite.dumpDataDir('gzip')).arrayBuffer()), { mode: 0o600 })
    for (const old of readdirSync(BACKUPS).filter((name) => name.startsWith('pglite-')).sort((a, b) => mtime(b) - mtime(a)).slice(KEEP)) rmSync(join(BACKUPS, old))
    log.info({ event: 'db.backed_up', file, from: last, to: config.build })
  },

  done(): void {
    writeFileSync(VERSION_FILE, config.build)
  },

  async setAsideLegacy(pglite: PGlite): Promise<void> {
    if (await schemaExists({ pglite, name: 'legacy' })) return
    if (!(await pglite.query(`select 1 from information_schema.tables where table_schema = 'public' and table_name = 'install_setting'`)).rows.length) return
    await pglite.exec(`begin;
      alter schema public rename to legacy;
      create schema public;
      ${await schemaExists({ pglite, name: 'pgboss' }) ? 'alter schema pgboss rename to legacy_pgboss;' : ''}
      commit;`)
    log.info({ event: 'db.legacy_set_aside' })
  },

  async syncSequences(pglite: PGlite): Promise<void> {
    await pglite.exec(`do $$ declare r record; begin
      for r in select table_name, column_name from information_schema.columns where table_schema = 'public' and column_default like 'nextval(%' loop
        execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce((select max(%I) from public.%I), 0) + 1, false)', 'public.' || r.table_name, r.column_name, r.column_name, r.table_name);
      end loop;
    end $$`)
  },

  async copyLegacySettings(pglite: PGlite): Promise<void> {
    if (!await schemaExists({ pglite, name: 'legacy' })) return
    await pglite.exec(`insert into public.setting (org_id, name, value) select '${HOME_ORG}', name, value from legacy.install_setting on conflict (org_id, name) do update set value = excluded.value`)
  },

  async copyLegacy(pglite: PGlite): Promise<void> {
    if (!await schemaExists({ pglite, name: 'legacy' })) return
    try {
      await pglite.transaction(async (tx) => { await tx.exec(COPY) })
    } catch (err) {
      await pglite.exec(`begin;
        drop schema public cascade;
        alter schema legacy rename to public;
        drop schema if exists pgboss cascade;
        ${await schemaExists({ pglite, name: 'legacy_pgboss' }) ? 'alter schema legacy_pgboss rename to pgboss;' : ''}
        commit;`)
      log.error({ event: 'db.legacy_upgrade_failed', error: err instanceof Error ? err.message : String(err) })
      throw err
    }
    await pglite.exec('drop schema legacy cascade; drop schema if exists legacy_pgboss cascade')
    log.info({ event: 'db.legacy_upgraded' })
  },
}

async function hasTables(pglite: PGlite): Promise<boolean> {
  return (await pglite.query(`select 1 from information_schema.tables where table_schema = 'public' limit 1`)).rows.length > 0
}

async function schemaExists({ pglite, name }: { pglite: PGlite; name: string }): Promise<boolean> {
  return (await pglite.query('select 1 from information_schema.schemata where schema_name = $1', [name])).rows.length > 0
}

function mtime(name: string): number {
  return statSync(join(BACKUPS, name)).mtimeMs
}

const AGENTS = `(select id from public.agent)`
const THREADS = `(select id from public.thread)`

const COPY = `
  insert into public.account (id, email, name, picture, pass, created_at)
    select id, email, name, picture, pass, created_at from legacy.person;
  insert into public.member (org_id, id, account_id, role, created_at, removed_at)
    select '${HOME_ORG}', id, id, role, created_at, removed_at from legacy.person;
  insert into public.session (id, token_hash, account_id, device, expires_at)
    select 'ses_' || substr(md5(s.hash), 1, 8), s.hash, s.person_id, p.device, s.expires_at
    from legacy.session s left join legacy.phone_sign_in p on p.session_hash = s.hash where s.expires_at > now()
    on conflict do nothing;

  insert into public.computer select id, name, token_hash, expires_at, version, gvisor, update_error, seen_at, created_at from legacy.computer;

  insert into public.agent (org_id, id, name, owner_id, instructions, summary, face, profile, featured, model, fallback_model, helper_models, harness,
    runs_on, net, code_execution, web_browser, shared, auto_archive_days, awake, channel_key, token_epoch, last_active_at, created_at)
    select '${HOME_ORG}', a.id, a.name,
      coalesce((select id from legacy.person where id = a.owner_id), (select id from legacy.person where role = 'owner' limit 1)),
      a.instructions, a.summary, a.face, a.profile, a.featured, a.model, a.fallback_model, a.helper_models, a.harness,
      a.runs_on, a.net, a.code_execution, a.web_browser, coalesce(not r.personal, a.shared),
      case when r.value::jsonb ? 'autoArchiveDays' then (r.value::jsonb ->> 'autoArchiveDays')::integer else 1 end,
      a.awake, a.channel_key, a.token_epoch, a.last_active_at, a.created_at
    from legacy.agent a left join legacy.record r on r.key = a.id and r.collection = 'agent' and not r.deleted;
  insert into public.agent_access (agent_id, member_id, kind)
    select distinct c.id, p.id, x.kind from legacy.record c
    cross join lateral (
      select 'use' as kind, e from jsonb_array_elements_text(coalesce(c.value::jsonb -> 'people', '[]')) e
      union all select 'sidebar', e from jsonb_array_elements_text(coalesce(c.value::jsonb -> 'sidebars', '[]')) e
    ) x
    join legacy.person p on p.email = x.e
    where c.collection = 'control' and not c.deleted and c.id in ${AGENTS}
    on conflict do nothing;

  insert into public.thread (id, agent_id, key, title, title_by, origin, channel, place, archived_at, created_at)
    select id, agent_id, key, title, title_by, origin, channel, place, archived_at, created_at from legacy.chat_thread where agent_id in ${AGENTS};
  update public.thread t set
      progress_state = case k.state when 'blocked' then 'needs_you' when 'review' then 'in_review' when 'done' then 'done' when 'canceled' then 'done' else 'working' end,
      waiting_on = k.blocked_on, steps = k.steps, progress_at = k.updated_at
    from (select distinct on (thread_id) * from legacy.task where thread_id is not null order by thread_id, updated_at desc) k where k.thread_id = t.id;
  insert into public.thread_link (thread_id, url, kind, label, repo, number, title, state, checks, head, etag, fails, checked_at, merged_at, created_at)
    select k.thread_id, p.url, 'pr', '#' || p.number, p.repo, p.number, p.title, p.state, p.checks, p.head, p.etag, p.fails, p.checked_at, p.merged_at, p.created_at
    from legacy.task_pr p join legacy.task k on k.id = p.task_id where k.thread_id in ${THREADS} on conflict do nothing;
  insert into public.thread_link (thread_id, url, kind, label, title, state, created_at)
    select k.thread_id, i.url, 'issue', i.key, i.title, i.state, i.created_at
    from legacy.task_issue i join legacy.task k on k.id = i.task_id where k.thread_id in ${THREADS} on conflict do nothing;
  insert into public.thread_member (thread_id, email, joined_at, seen_at, archived_at, mentioned_at)
    select thread_id, email, joined_at, seen_at, archived_at, mentioned_at from legacy.thread_member;

  insert into public.channel (id, agent_id, kind, status, account, owner_address, secrets, open, allowed, created_at)
    select id, agent_id, kind, status, account, owner_address, secrets, open, allowed, created_at from legacy.channel where agent_id in ${AGENTS};
  insert into public.avatar (agent_id, platform, sha256, png, url) select agent_id, 'github', sha256, png, url from legacy.github_face where agent_id in ${AGENTS};
  insert into public.avatar (agent_id, platform, sha256, nick) select agent_id, 'discord', face, nick from legacy.discord_profile where agent_id in ${AGENTS};
  insert into public.github_intro (agent_id, thread) select agent_id, thread from legacy.github_thread where agent_id in ${AGENTS};
  insert into public.incident (agent_id, chat_id, key, message_id, created_at) select agent_id, chat_id, key, message_id, created_at from legacy.post_incident;
  insert into public.post (agent_id, platform, chat_id, place, text, incident, created_at) select agent_id, platform, chat_id, place, text, incident, created_at from legacy.agent_post order by seq;
  insert into public.received (key, at) select key, at from legacy.inbound_event;
  insert into public.agent_key (id, agent_id, name, hosts, header, value, created_at, used_at)
    select id, agent_id, name, hosts, header, value, created_at, used_at from legacy.agent_secret where agent_id in ${AGENTS};

  insert into public.connection (id, kind, name, owner_id, config, everyone, created_at, reconnected_at, account, sign_in, changed_by)
    select id, kind, name, owner_id, config, everyone, created_at, reconnected_at, account, sign_in, changed_by from legacy.connection;
  insert into public.connection_access (id, connection_id, agent_id, created_at)
    select id, connection_id, agent_id, created_at from legacy.connection_grant where agent_id in ${AGENTS};
  insert into public.tool_call (id, at, agent_id, connection_id, tool, reason, outcome, ms, approved_by, problem)
    select id, at, agent_id, connection_id, tool, reason, outcome, ms, approved_by, problem from legacy.connection_event;
  insert into public.tool_rule (agent_id, connection_id, tool, state, changed_by, changed_at)
    select agent_id, connection_id, tool, state, changed_by, changed_at from legacy.tool_permission;

  insert into public.routine (id, agent_id, name, origin, plan, at, cron, until, next_run_at, run_status, run_at, run_text, failures, created_by, created_at)
    select id, agent_id, name, origin, plan, at, cron, until, next_run_at, case when run_status = 'failed' then 'failed' end, run_at, run_text, failures, created_by, created_at
    from legacy.inbox_source where kind = 'schedule' and agent_id in ${AGENTS};
  insert into public.webhook (id, agent_id, name, secret, threads, filter, fingerprint, thread, card, skipped, last_at, created_by, created_at)
    select id, agent_id, name, coalesce(secret, ''), threads, filter, fingerprint, thread, card, skipped, last_at, created_by, created_at
    from legacy.inbox_source where kind = 'webhook' and agent_id in ${AGENTS};
  insert into public.delivery (id, webhook_id, agent_id, fingerprint, group_key, text, sample, seen, thread_id, message_id, last_at, created_at)
    select id, source_id, agent_id, coalesce(fingerprint, digest, id), group_key, text, sample, seen, thread_id, message_id, last_at, created_at
    from legacy.inbox_item where source_id in (select id from public.webhook) on conflict do nothing;
  insert into public.webhook_thread (webhook_id, group_key, thread_id)
    select source_id, group_key, thread_id from legacy.inbox_thread where source_id in (select id from public.webhook);

  insert into public.artifact (id, agent_id, created_by, title, titled, access, people, entry, share_token, ver, created_at, updated_at)
    select id, agent_id, created_by, title, titled, access, people, entry, share_token, ver, created_at, updated_at from legacy.artifact;
  insert into public.artifact_file (artifact_id, path, type, body) select artifact_id, path, type, body from legacy.artifact_file;
  insert into public.template (id, agent_id, name, face, summary, instructions, apps, shared_by, created_at)
    select id, agent_id, name, face, summary, instructions, apps, shared_by, created_at from legacy.team_template;
  insert into public.ask (id, agent_id, kind, input, title, why, origin, status, note, reply, told, member_id, wake_id, created_at, answered_at, expires_at, carry_on_at)
    select id, agent_id, kind, input, title, why, origin, status, note, reply, told, person_id, wake_id, created_at, answered_at, expires_at, carry_on_at
    from legacy.ask where agent_id in ${AGENTS};
`
