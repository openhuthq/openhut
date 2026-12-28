import { setTimeout as sleep } from 'node:timers/promises'
import { sql, type ExpressionBuilder } from 'kysely'
import { isAdmin, type Caller } from '../../server/team/identity.ts'
import { publicAddress } from '../../server/platform/address.ts'
import { config as platform } from '../../server/platform/config.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { emit, log } from '../../server/platform/events.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { newId, newToken, seal, unseal } from '../../server/platform/secrets.ts'
import { settings } from '../../server/platform/settings.ts'
import { artifactService } from '../artifacts/service.ts'
import { exchange, gitRegistered, pendingGrant, signInRegistered, startHosting, type Grant } from '../connections/cloudflare.ts'
import { APP_MB, cloudflare, cloudflareApi, Rejected, signInPage, type Hosting, type Resources, type Team } from './cloudflare.ts'
import { repos, type Code } from './git.ts'

type Pending = { actor: string; host: string; release: string; viewers: string[]; members: string[]; until: number }
type Deployment = Resources & { pending?: Pending; publishedTitle?: string; code?: Code }
type Saved = Hosting & Grant
type Zone = { id: string; name: string; account: { id: string; name: string } }
const ICON = sql<string | null>`substring(left(html, 400000) from '<link rel="icon" href="(data:image/svg[+]xml[^"]+)"')`.as('icon')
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
  const us = await team()
  const accounts = [...new Set(zones.map((z) => z.account.id))]
  const registered = await signInRegistered()
  const offer = (account: string) => signInPage({ token: grant.token, account }).offer(us).catch(() => null)
  const offers = new Map(await Promise.all(accounts.map(async (account) => [account, await offer(account)] as const)))
  return zones.map((z) => ({ id: z.id, name: z.name, account: z.account.name, signIn: registered ? (offers.get(z.account.id) ?? null) : null }))
}

export async function connect(actor: string, { ticket, zone, id: app, signIn }: { ticket: string; zone: string; id: string; signIn: boolean }) {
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
  return { base: config.base, ...(signIn && (await startHosting(actor, app, true))) }
}

async function team(): Promise<Team> {
  const org = platform.cloud && (await db.selectFrom('org').select('name').where('id', '=', orgScope.current()).executeTakeFirst())
  const apps = await db.selectFrom('team_app').select('resources').execute()
  const ours = new Set(apps.map((app) => (JSON.parse(app.resources) as Resources).access))
  return { name: settings.teamName() ?? (org ? org.name : undefined), website: settings.website(), ours }
}

export async function setSignIn(grant?: Grant) {
  if (!grant) return 'none'
  return signInPage(await provider()).set(await team(), grant.token)
}

export async function signInWays() {
  return { ways: await signInPage(await provider()).ways() }
}

const refreshing = new Map<string, Promise<Saved>>()
function provider() {
  const org = orgScope.current()
  const current = refreshing.get(org) ?? freshProvider().finally(() => refreshing.delete(org))
  refreshing.set(org, current)
  return current
}

async function freshProvider() {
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

function plain(title: string) {
  const text = title.replace(/\s+/g, ' ').replace(/(?![\u200c\u200d\ufe0f])[\p{Cc}\p{DI}]/gu, '').trim()
  return /[^\s\p{DI}]/u.test(text) ? text : 'Team app'
}

export async function requestPublish({ bot, artifact, version, held }: { bot: string; artifact: string; version: number; held?: { lease: string; resources: string } }) {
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
  if (meta.files.length !== 1 || meta.files[0].size > APP_MB * 1024 * 1024) throw new HttpError(400, `Use a single self-contained HTML file up to ${APP_MB} MB.`)
  const html = await artifactService.read({ botId: bot, artifact, ver: version, path: source.entry })
  const existing = await db.selectFrom('team_app').select(['id', 'version']).where('artifact', '=', artifact).executeTakeFirst()
  const data = { version, html, title: plain(source.title), release: newToken('rev'), ...(held && { resources: held.resources }) }
  const id = existing?.id ?? newId('app')
  if (existing) {
    const changed = await db
      .updateTable('team_app')
      .set(data)
      .where('id', '=', id)
      .where('version', '<=', version)
      .where((eb) => (held ? eb('lease', '=', held.lease) : eb.or([unlocked(eb), eb('lease', 'like', 'git%')])))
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
      .values({ id, bot, artifact, slug, resources: '{}', ...data, viewers: [], live: null, lease: null, locked_until: null })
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
  const query = db.selectFrom('team_app').select(['id', 'bot', 'artifact', 'title', 'slug', 'version', 'live', ICON]).orderBy('title')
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
  let reconnect = false
  const synced = syncCode({ id }).catch(async (error) => {
    reconnect = denied(error) && await gitRegistered()
    gitFailed(id)(error)
  })
  await Promise.race([synced, sleep(8000, undefined, { ref: false })])
  const app = await db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirst()
  if (!app) throw new HttpError(404, 'App not found.')
  const row = await hosting()
  const base = row ? (JSON.parse(unseal(row.config)) as Saved).base : null
  const members = await people().execute()
  const { pending, code }: Deployment = JSON.parse(app.resources)
  const notes = [
    code?.refused,
    code?.tried && unsaved(app.live, code) && `Version ${app.live} isn’t in Git yet. OpenHut will try again.`,
    app.version !== app.live && code?.draft === app.version && 'This draft came from Git.',
    app.version !== app.live && code?.without === app.live && `The code in Git was edited without version ${app.live}, which is live now. Check that this draft still has its changes.`,
  ]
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
    code: { remote: code?.remote ?? null, note: notes.filter(Boolean).join(' ') || null, reconnect },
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

const unlocked = (eb: ExpressionBuilder<Database, 'team_app'>) => eb.or([eb('lease', 'is', null), eb('locked_until', '<', new Date())])

async function claim({ id, release }: { id: string; release?: string }) {
  const lease = newToken(release ? 'lock' : 'git')
  const app = await db
    .updateTable('team_app')
    .set({ lease, locked_until: sql<Date>`now() + interval '10 minutes'` })
    .where('id', '=', id)
    .where('release', '=', (eb) => (release ? eb.val(release) : eb.ref('release')))
    .where((eb) => (release ? eb.or([unlocked(eb), eb('lease', 'like', 'git%')]) : unlocked(eb)))
    .returningAll()
    .executeTakeFirst()
  if (!app) return
  const resources: Deployment = JSON.parse(app.resources)
  const update = () => db.updateTable('team_app').where('id', '=', id).where('lease', '=', lease)
  const save = async () => {
    await update().set({ resources: JSON.stringify(resources) }).returning('id').executeTakeFirstOrThrow()
  }
  const free = () => update().set({ lease: null, locked_until: null }).execute()
  return { app, lease, resources, update, save, free }
}

type Held = NonNullable<Awaited<ReturnType<typeof claim>>> & { config: Saved }
const unsaved = (live: number | null, code?: Code) => (live ?? 0) > (code?.ver ?? 0) && !code?.refused
const pause = (tries: number) => Math.min(60, 2 * 2 ** tries) * 60_000
const denied = (error: unknown) => error instanceof Rejected && (error.upstream === 401 || error.upstream === 403)
const gitFailed = (app?: string) => (error: unknown) => {
  if (!denied(error)) log.warn({ event: 'app.git_failed', app, error: messageOf(error) })
}

async function commitByPerson({ app, resources, config }: Held) {
  const { code } = resources
  const git = repos(config)
  const head = await git.head(app.slug)
  const ours = code?.next?.find((commit) => commit.head === head)
  if (!head && code?.remote && !(await git.find(app.slug))) resources.code = { head: code.head, page: code.page }
  else if (ours) resources.code = { ...code, ...ours, next: undefined }
  else if (head !== code?.head) return head
}

async function draftFromGit({ app, lease, resources, save, config }: Held, head: string) {
  const { code } = resources
  const pushed = await repos(config).read({ name: app.slug, head })
  if ('refused' in pushed) {
    resources.code = { ...code, head, next: undefined, refused: pushed.refused }
    await save()
    return 'The code changed in Git, but it can’t be used. ' + pushed.refused
  }
  const { html, page } = pushed
  const read: Code = { ...code, head, page, next: undefined, refused: undefined }
  if (page === code?.page) {
    resources.code = read
    return
  }
  await save()
  const artifact = await db.selectFrom('artifact').select(['ver', 'access']).where('id', '=', app.artifact).where('agent_id', '=', app.bot).executeTakeFirst()
  if (artifact?.access !== 'private') {
    const refused = 'The code changed in Git, but the draft here is shared or gone. Ask the bot to make it private, then reopen this.'
    resources.code = { ...code, head: undefined, next: undefined, refused }
    await save()
    return refused
  }
  const { files }: { files: { path: string }[] } = JSON.parse(await artifactService.read({ botId: app.bot, artifact: app.artifact, ver: artifact.ver }))
  const remove = files.map((file) => file.path).filter((path) => path !== 'index.html')
  const kept = !remove.length && (await artifactService.read({ botId: app.bot, artifact: app.artifact, path: 'index.html' })) === html
  const { ver } = kept
    ? artifact
    : await artifactService.publish({ botId: app.bot, createdBy: app.bot, artifact: app.artifact, ver: artifact.ver, note: 'Edited in Git', files: [{ path: 'index.html', text: html }], remove })
  const taken = { ...read, ver, draft: ver, without: (unsaved(app.live, read) && app.live) || code?.without }
  await requestPublish({ bot: app.bot, artifact: app.artifact, version: ver, held: { lease, resources: JSON.stringify({ ...resources, code: taken }) } })
  resources.code = taken
  return 'The code changed in Git. Reopen the app to review it.'
}

async function saveInGit({ app, resources, save, config }: Held) {
  const { live } = app
  const { code } = resources
  if (!live || !unsaved(live, code)) return
  const version = await db.selectFrom('artifact_version').select(['title', 'note']).where('artifact_id', '=', app.artifact).where('ver', '=', live).executeTakeFirst()
  const bot = await db.selectFrom('agent').select('name').where('id', '=', app.bot).executeTakeFirst()
  const title = version?.title ?? app.title
  const saved = await repos(config).commit({
    name: app.slug,
    title,
    bot: bot?.name ?? 'OpenHut',
    message: version?.note || title,
    html: live === app.version ? app.html : await artifactService.read({ botId: app.bot, artifact: app.artifact, ver: live, path: 'index.html' }),
    head: code?.head,
    before: async ({ remote, ...next }) => {
      resources.code = { ...code, remote, next: [...(code?.next ?? []), { ...next, ver: live }].slice(-20) }
      await save()
    },
  }).catch(async (error) => {
    if (resources.code?.next?.length) {
      resources.code.tried = Date.now()
      await save()
    }
    throw error
  })
  resources.code = { ...saved, ver: live, pushed: code?.pushed }
  await save()
}

async function syncCode({ id, pushed }: { id: string; pushed?: string }) {
  const row = await db.selectFrom('team_app').select(['live', 'release', 'resources']).where('id', '=', id).executeTakeFirst()
  if (!row) return
  const { code, pending }: Deployment = JSON.parse(row.resources)
  if ((row.live === null && !code) || (pending?.release === row.release && pending.until > Date.now())) return
  const config = await provider()
  const claimed = await claim({ id })
  if (!claimed) return
  const held = { ...claimed, config }
  const { resources } = held
  try {
    const head = await commitByPerson(held)
    if (head) await draftFromGit(held, head)
    if (resources.code && pushed) resources.code.pushed = pushed
    await held.save()
    await saveInGit(held)
  } finally {
    await held.free()
  }
}

export async function refreshCode() {
  const rows = await db.selectFrom('team_app').select(['id', 'slug', 'live', 'resources']).execute()
  const apps = rows.map((row) => ({ ...row, code: (JSON.parse(row.resources) as Deployment).code })).filter((app) => app.live !== null || app.code)
  if (!apps.length) return
  const pushes = await repos(await provider()).pushes().catch(gitFailed())
  if (!pushes) return
  for (const { id, slug, live, code } of apps) {
    const pushed = pushes.get(slug)
    const due = unsaved(live, code) && (code?.tried ?? 0) < Date.now() - pause(code?.next?.length ?? 0)
    if (due || pushed !== code?.pushed || (!pushed && code?.head)) await syncCode({ id, pushed }).catch(gitFailed(id))
  }
}

export async function publish(actor: string, id: string, release: string, host: string, viewers: string[] | null, resume?: Pending) {
  const config = await provider()
  const claimed = await claim({ id, release })
  if (!claimed) throw new HttpError(409, 'This app changed, or someone else is publishing it. Reopen the app and try again.')
  const { app, resources, update, save, free } = claimed
  const held = { ...claimed, config }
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
      const head = app.version !== app.live && (await commitByPerson(held).catch(gitFailed(id)))
      const news = head && (await draftFromGit(held, head).catch((error) => {
        gitFailed(id)(error)
        return 'The code changed in Git, but OpenHut couldn’t read it. Try again.'
      }))
      if (news) throw new HttpError(409, news)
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
      const deployed = await worker.deploy(resources, save, { title: app.title, release, html: app.html, viewers })
      if (!deployed) {
        resources.pending = resume ?? { actor, release, host, viewers, members: ids, until: Date.now() + 45 * 60_000 }
        await save()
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
    await free()
    if (viewers && unsaved(app.version, resources.code)) void syncCode({ id }).catch(gitFailed(id))
    return { url: viewers ? 'https://' + host : null }
  } catch (error) {
    if (resume) {
      delete resources.pending
      await update().set({ resources: JSON.stringify(resources) }).execute()
    }
    throw error
  } finally {
    await free()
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
  const running = new Set<() => Promise<void>>()
  async function everywhere(run: () => Promise<void>) {
    if (running.has(run)) return
    running.add(run)
    try {
      await orgScope.each(() => run().catch(() => log.warn({ event: 'apps.refresh_failed' })))
    } finally {
      running.delete(run)
    }
  }
  async function tick() {
    await everywhere(refreshViewers)
    await everywhere(refreshCode)
  }
  void tick()
  setInterval(tick, 5 * 60_000).unref()
}
