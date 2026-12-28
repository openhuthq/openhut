import { sql } from 'kysely'
import { isAdmin, type Caller } from '../../server/team/identity.ts'
import { publicAddress } from '../../server/platform/address.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { emit, log } from '../../server/platform/events.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { newId, newToken, seal, unseal } from '../../server/platform/secrets.ts'
import { artifactService } from '../artifacts/service.ts'
import { exchange, pendingGrant, type Grant } from '../connections/cloudflare.ts'
import { cloudflare, cloudflareApi, type Hosting, type Resources } from './cloudflare.ts'

type Pending = { actor: string; host: string; release: string; viewers: string[]; members: string[]; until: number }
type Deployment = Resources & { pending?: Pending; publishedTitle?: string }
type Saved = Hosting & Grant
type Zone = { id: string; name: string; account: { id: string; name: string } }
const hosting = () => db.selectFrom('app_hosting').selectAll().executeTakeFirst()
const people = () =>
  db
    .selectFrom('member')
    .innerJoin('account', 'account.id', 'member.account_id')
    .select(['member.id', 'account.email', 'member.role'])
    .where('member.removed_at', 'is', null)
    .where('account.email_verified', '=', true)

export async function choices(actor: string, ticket: string) {
  const grant = await pendingGrant(actor, ticket)
  const zones = await cloudflareApi(grant.token)<Zone[]>('/zones?status=active&per_page=50')
  return zones.map((z) => ({ id: z.id, name: z.name, account: z.account.name }))
}

export async function connect(actor: string, ticket: string, zone: string) {
  const grant = await pendingGrant(actor, ticket)
  const api = cloudflareApi(grant.token)
  const selected = await api<Zone>('/zones/' + zone)
  const account = selected.account.id
  const org = await api<{ auth_domain: string }>('/accounts/' + account + '/access/organizations')
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(org?.auth_domain))
    throw new HttpError(409, 'Finish Zero Trust onboarding with Cloudflare first.')
  const config = { ...grant, zone, account, base: 'internal.' + selected.name, issuer: 'https://' + org.auth_domain }
  await cloudflare(config).check()
  await db.transaction().execute(async (tx) => {
    const used = await tx.deleteFrom('app_signin').where('id', '=', ticket).where('actor', '=', actor).returning('id').executeTakeFirst()
    if (!used) throw new HttpError(409, 'This connection request expired.')
    const id = orgScope.current()
    const prev = await tx.selectFrom('app_hosting').selectAll().where('id', '=', id).forUpdate().executeTakeFirst()
    if (prev) {
      const old: Saved = JSON.parse(unseal(prev.config))
      if (old.zone !== zone || old.account !== account || (old.base !== config.base && old.base !== 'tools.' + selected.name))
        throw new HttpError(409, 'Reconnect the original hosting account and domain.')
      // Reauthorizing an existing installation must keep its published URLs.
      config.base = old.base
      await tx.updateTable('app_hosting').set({ config: seal(JSON.stringify(config)) }).where('id', '=', id).execute()
    } else await tx.insertInto('app_hosting').values({ id, config: seal(JSON.stringify(config)) }).execute()
  })
  return { base: config.base }
}

async function provider() {
  const row = await hosting()
  if (!row) throw new HttpError(409, 'Connect Cloudflare first.')
  const config: Saved = JSON.parse(unseal(row.config))
  if (config.expires < Date.now() + 300000) {
    if (!config.refresh) throw new HttpError(409, 'Reconnect Cloudflare.')
    Object.assign(config, await exchange({ grant_type: 'refresh_token', refresh_token: config.refresh }))
    const changed = await db
      .updateTable('app_hosting')
      .set({ config: seal(JSON.stringify(config)) })
      .where('config', '=', row.config)
      .returning('id')
      .executeTakeFirst()
    if (!changed) throw new HttpError(409, 'The connection changed. Retry.')
  }
  return config
}

export async function requestPublish(bot: string, artifact: string, version: number) {
  const source = await db
    .selectFrom('artifact')
    .selectAll()
    .where('id', '=', artifact)
    .where('agent_id', '=', bot)
    .where('ver', '=', version)
    .where('access', '=', 'private')
    .where('entry', '=', 'index.html')
    .executeTakeFirst()
  if (!source) throw new HttpError(404, 'Use your own current private index.html draft.')
  const meta = JSON.parse(await artifactService.read({ botId: bot, artifact, ver: version }))
  if (meta.files.length !== 1 || meta.files[0].size > 400 * 1024) throw new HttpError(400, 'Use a single self-contained HTML file up to 400 KB.')
  const html = await artifactService.read({ botId: bot, artifact, ver: version, path: source.entry })
  const existing = await db.selectFrom('team_app').select(['id', 'version']).where('artifact', '=', artifact).executeTakeFirst()
  const data = { version, html, title: source.title, release: newToken('rev') }
  const id = existing?.id ?? newId('app')
  if (existing) {
    const changed = await db
      .updateTable('team_app')
      .set(data)
      .where('id', '=', id)
      .where('version', '<=', version)
      .where((eb) => eb.or([eb('lease', 'is', null), eb('locked_until', '<', new Date())]))
      .returning('id')
      .executeTakeFirst()
    if (!changed) throw new HttpError(409, 'The app is publishing or has a newer draft.')
  } else {
    const slug =
      (source.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 40)
        .replace(/^-|-$/g, '') || 'app') +
      '-' +
      id.slice(4)
    await db
      .insertInto('team_app')
      .values({ id, bot, artifact, slug, ...data, viewers: [], live: null, resources: '{}', lease: null, locked_until: null })
      .execute()
  }
  const base = publicAddress()
  return `App: ${base}/bots/${bot}/a/${artifact}`
}

export async function botApps(bot: string) {
  const row = await hosting()
  const base = row && (JSON.parse(unseal(row.config)) as Saved).base
  const apps = await db.selectFrom('team_app').select(['title', 'slug', 'live', 'version']).where('bot', '=', bot).orderBy('title').execute()
  return apps.map(({ title, slug, live, version }) => ({
    title,
    draftVersion: version,
    liveVersion: live,
    url: live && base ? 'https://' + slug + '.' + base : null,
  }))
}

export async function listApps(actor: Caller) {
  const row = await hosting()
  const base = row ? (JSON.parse(unseal(row.config)) as Saved).base : null
  const query = db.selectFrom('team_app').select(['id', 'bot', 'artifact', 'title', 'slug', 'version', 'live']).orderBy('title')
  if (!isAdmin(actor)) {
    const viewer = actor.id
    const person = await people().where('member.id', '=', viewer).executeTakeFirst()
    const rows = person && base ? await query.select(['viewers', 'resources']).where('live', 'is not', null).execute() : []
    const apps = rows.flatMap(({ viewers, resources, ...app }) => {
      const { members, publishedTitle }: Deployment = JSON.parse(resources)
      const index = members?.indexOf(viewer) ?? -1
      if (index < 0 || viewers[index] !== person?.email || !app.live) return []
      return [{ ...app, version: app.live, title: publishedTitle ?? (app.live === app.version ? app.title : 'Team app') }]
    })
    return { base: apps.length ? base : null, apps }
  }
  const apps = await query.execute()
  return { base, apps }
}

export async function review(id: string) {
  const app = await db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirst()
  if (!app) throw new HttpError(404, 'App not found.')
  const row = await hosting()
  const base = row ? (JSON.parse(unseal(row.config)) as Saved).base : null
  const members = await people().execute()
  const { pending }: Deployment = JSON.parse(app.resources)
  const publishing = pending?.release === app.release && pending.until > Date.now()
  return {
    id,
    bot: app.bot,
    artifact: app.artifact,
    title: app.title,
    html: app.html,
    version: app.version,
    live: app.live,
    release: app.release,
    publishing,
    viewers: publishing ? pending.viewers : app.viewers,
    members: members.map((p) => p.email),
    host: base && app.slug + '.' + base,
  }
}

export async function publishStatus(id: string) {
  const app = await db.selectFrom('team_app').select(['release', 'resources', 'live']).where('id', '=', id).executeTakeFirstOrThrow()
  const { pending, active }: Deployment = JSON.parse(app.resources)
  return { publishing: pending?.release === app.release && pending.until > Date.now(), published: app.live ? active : null }
}

// A saved approval can outlive the sheet. The lease, version, domain and identities are checked again before upload.
const scheduled = new Set<string>()
function schedule(id: string) {
  const org = orgScope.current()
  const key = org + '/' + id
  if (scheduled.has(key)) return
  scheduled.add(key)
  setTimeout(() => {
    scheduled.delete(key)
    void orgScope.run(org, () => resumePublish(id)).catch(() => log.warn({ event: 'app.publish_failed', app: id }))
  }, 15_000).unref()
}

export async function resumePublish(id: string) {
  const row = await db.selectFrom('team_app').select(['release', 'resources']).where('id', '=', id).executeTakeFirst()
  if (!row) return
  const { pending }: Deployment = JSON.parse(row.resources)
  if (!pending || pending.release !== row.release || pending.until <= Date.now()) return
  const { host, actor, release, viewers } = pending
  const worker = cloudflare(await provider()).worker('oh-' + id.replace('_', '-'), host)
  if (!await worker.ready()) return schedule(id)
  await publish(actor, id, release, host, viewers, pending)
}

export async function publish(actor: string, id: string, release: string, host: string, viewers: string[] | null, resume?: Pending) {
  const config = await provider()
  const lease = newToken('lock')
  const app = await db
    .updateTable('team_app')
    .set({ lease, locked_until: sql<Date>`now() + interval '10 minutes'` })
    .where('id', '=', id)
    .where('release', '=', release)
    .where((eb) => eb.or([eb('lease', 'is', null), eb('locked_until', '<', new Date())]))
    .returningAll()
    .executeTakeFirst()
  if (!app) throw new HttpError(409, 'This draft changed or another release is in progress. Reopen the review.')
  const update = () => db.updateTable('team_app').where('id', '=', id).where('lease', '=', lease)
  const resources: Deployment = JSON.parse(app.resources)
  try {
    if (app.slug + '.' + config.base !== host) throw new HttpError(409, 'The destination changed.')
    const worker = cloudflare(config).worker('oh-' + id.replace('_', '-'), host)
    const pending = resources.pending
    if (resume && (!pending || pending.until !== resume.until || pending.until <= Date.now())) return
    if (!resume && viewers && pending?.release === release && pending.until > Date.now()) throw new HttpError(409, 'This app is already publishing.')
    if (!resume) delete resources.pending
    if (viewers) {
      const members = await people().execute()
      if (!members.some((m) => m.id === actor && m.role !== 'member') || viewers.some((v) => !members.some((m) => m.email === v))) {
        throw new HttpError(403, 'Only active teammates with verified email can receive access.')
      }
      const current = await db
        .selectFrom('artifact')
        .select('ver')
        .where('id', '=', app.artifact)
        .where('agent_id', '=', app.bot)
        .where('access', '=', 'private')
        .executeTakeFirst()
      if (current?.ver !== app.version) throw new HttpError(409, 'Ask the bot to submit the current private version.')
      const ids = viewers.map(email => members.find(m => m.email === email)!.id)
      if (resume && ids.some((value, i) => resume.members[i] !== value)) throw new HttpError(403, 'The people with access changed.')
      const deployed = await worker.deploy(
        resources,
        async (state) => {
          await update()
            .set({ resources: JSON.stringify(state) })
            .returning('id')
            .executeTakeFirstOrThrow()
        },
        { release, html: app.html, viewers },
      )
      if (!deployed) {
        resources.pending = resume ?? { actor, release, host, viewers, members: ids, until: Date.now() + 45 * 60_000 }
        await update().set({ resources: JSON.stringify(resources) }).returning('id').executeTakeFirstOrThrow()
        schedule(id)
        return { publishing: true }
      }
      delete resources.pending
      resources.active = release
      resources.members = ids
      resources.publishedTitle = app.title
    } else if (resources.created) await worker.close()
    await update()
      .set({ resources: JSON.stringify(resources), viewers: viewers ?? [], live: viewers ? app.version : null, release: newToken('rev') })
      .returning('id')
      .executeTakeFirstOrThrow()
    emit({ name: viewers ? 'app.published' : 'app.unpublished', actor: { id: actor }, target: { type: 'team_app', id, version: app.version } })
    return { url: viewers ? 'https://' + host : null }
  } catch (error) {
    if (resume) {
      delete resources.pending
      await update().set({ resources: JSON.stringify(resources) }).execute()
    }
    throw error
  } finally {
    await update().set({ lease: null, locked_until: null }).execute()
  }
}

export async function refreshViewers() {
  const rows = await db.selectFrom('team_app').select(['id', 'resources', 'viewers', 'live', 'release']).execute()
  for (const row of rows) {
    const { pending }: Deployment = JSON.parse(row.resources)
    if (pending?.release === row.release && pending.until > Date.now()) schedule(row.id)
  }
  const apps = rows.filter(row => row.live !== null)
  if (!apps.length) return
  const cf = cloudflare(await provider())
  const active = new Map((await people().execute()).map((m) => [m.id, m.email]))
  for (const app of apps) {
    const { database, members, active: release }: Resources = JSON.parse(app.resources)
    if (!database || !members || !release) continue
    const viewers = app.viewers.filter((email, index) => active.get(members[index]) === email)
    await cf.renew(database, release, viewers).catch(() => log.warn({ event: 'app.grant_refresh_failed', app: app.id }))
  }
}

export function startRenewal() {
  let running = false
  async function tick() {
    if (running) return
    running = true
    try {
      await orgScope.each(() => refreshViewers().catch(() => log.warn({ event: 'apps.refresh_failed' })))
    } finally {
      running = false
    }
  }
  void tick()
  setInterval(tick, 5 * 60_000).unref()
}
