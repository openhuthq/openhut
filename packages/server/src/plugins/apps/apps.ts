import { setTimeout as sleep } from 'node:timers/promises'
import { sql, type ExpressionBuilder, type Insertable } from 'kysely'
import { appState } from '@openhut/common/team-app.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { removal } from '../../server/bots/removal.ts'
import { isAdmin, type Caller } from '../../server/team/identity.ts'
import { publicAddress } from '../../server/platform/address.ts'
import { config as platform } from '../../server/platform/config.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { emit, listen, log } from '../../server/platform/events.ts'
import { deleted } from '../../server/platform/responses.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { newId, newToken, seal, unseal } from '../../server/platform/secrets.ts'
import { settings } from '../../server/platform/settings.ts'
import { artifactService } from '../artifacts/service.ts'
import { exchange, gitRegistered, holdGrant, pendingGrant, signInRegistered, tokenPage, type Grant } from '../connections/cloudflare.ts'
import { asks } from '../../core/asks.ts'
import { durable } from '../../core/durable.ts'
import { APP_MB, cloudflare, cloudflareApi, refused, Rejected, signInPage, type AppFile, type Hosting, type Resources, type Team } from './cloudflare.ts'
import { privateSnapshot, type Replacement } from './snapshots.ts'
import { repos, type Code } from './git.ts'
import { callApp, SERVER_FILE, serverIn, type AppCall } from './server-code.ts'
import { chooseAddress, firstAddress, readable } from './addresses.ts'

type Pending = { actor: string; host: string; release: string; viewers: string[]; members: string[]; until: number }
type Sent = { ver: number; commit: string; by: string }
type Deployment = Resources & { address?: string; pending?: Pending; failed?: string; why?: string; publishedTitle?: string; code?: Code; sent?: Sent; asked?: string[] }
type Saved = Hosting & Grant
type Zone = { id: string; name: string; account: { id: string; name: string } }
const ADDRESS = sql<string>`coalesce(resources::json ->> 'address', slug)`.as('slug')
const ICON = sql<string | null>`substring(left(html, 400000) from '<link rel="icon"[^>]* href="(data:image/svg[+]xml[^"]+)"')`.as('icon')
const hosting = () => db.selectFrom('app_hosting').selectAll().executeTakeFirst()
const people = () =>
  db
    .selectFrom('member')
    .innerJoin('account', 'account.id', 'member.account_id')
    .select(['member.id', 'account.email', 'member.role'])
    .where('member.removed_at', 'is', null)
    .where('account.email_verified', '=', true)

async function teammates() {
  const rows = await db
    .selectFrom('member')
    .innerJoin('account', 'account.id', 'member.account_id')
    .select(['member.id', 'account.email', 'account.name'])
    .where('member.removed_at', 'is', null)
    .execute()
  return new Map(rows.map(({ id, email, name }) => [id, { name: name || email, email }]))
}

export async function ownToken(actor: string, token: string) {
  if (!/^[\w-]{30,200}$/.test(token)) throw new HttpError(400, 'Paste the whole token from Cloudflare.')
  await cloudflareApi(token)('/zones?per_page=5').catch((error) => {
    throw refused(error) ? new HttpError(400, 'Cloudflare didn’t accept this token. Copy it again, or create a new one.') : error
  })
  return { ticket: await holdGrant(actor, { token, expires: Number.MAX_SAFE_INTEGER }) }
}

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

export async function connect(actor: string, { ticket, zone, signIn }: { ticket: string; zone: string; signIn: boolean }) {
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
  const left = signIn ? await dress({ hosting: config, grant }) : null
  return { base: config.base, left }
}

async function team(base?: string): Promise<Team> {
  const org = platform.cloud && (await db.selectFrom('org').select('name').where('id', '=', orgScope.current()).executeTakeFirst())
  const apps = await db.selectFrom('team_app').select('resources').execute()
  const ours = new Set(apps.flatMap((app) => {
    const { access, links }: Resources = JSON.parse(app.resources)
    return [access, ...(links ?? []).map((link) => link.access)]
  }))
  const domain = base?.slice(base.indexOf('.') + 1)
  return { name: settings.teamName() ?? (org ? org.name : domain), website: settings.website() ?? (domain && 'https://' + domain), ours }
}

export const ownSignIn = async () => ({ left: await setSignIn(await provider()) })

export async function setSignIn(grant?: Grant) {
  if (!grant) return 'none'
  return dress({ hosting: await provider(), grant })
}

const DRESS_AGAIN_MS = 2 * 60_000

const dressing = durable<{ grant: string }>('app-sign-in', 'latest', async ({ grant }) => {
  await dress({ hosting: await provider(), grant: JSON.parse(unseal(grant)) })
})

// The person approved this once. Cloudflare being down must not cost them another approval.
async function dress({ hosting, grant }: { hosting: Hosting; grant: Grant }): Promise<string | null> {
  try {
    return await signInPage(hosting).set(await team(hosting.base), grant.token)
  } catch (error) {
    log.warn({ event: 'app.sign_in_page_failed', error: messageOf(error) })
    if (refused(error) || Date.now() + DRESS_AGAIN_MS > grant.expires) return 'none'
    await dressing.send(orgScope.current(), { grant: seal(JSON.stringify(grant)) }, { afterMs: DRESS_AGAIN_MS })
    return 'later'
  }
}

export async function signInWays() {
  const hosting = await provider()
  const page = signInPage(hosting)
  const offer = async () => ((await signInRegistered()) ? page.offer(await team(hosting.base)) : null)
  const [ways, offered] = await Promise.all([page.ways(), offer().catch(() => null)])
  return { ways, offer: offered }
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

const repoName = ({ title, id }: { title: string; id: string }) =>
  (title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '') || 'app') +
  '-' +
  id.slice(4)

async function insertApp(app: Insertable<Database['team_app']>) {
  await db.transaction().execute(async (tx) => {
    await tx.insertInto('team_app').values(app).execute()
    const address = await firstAddress({ db: tx, id: app.id, name: app.title })
    const resources: Deployment = JSON.parse(app.resources)
    await tx.updateTable('team_app').set({ resources: JSON.stringify({ ...resources, address }) }).where('id', '=', app.id).execute()
  })
}

export const APP_NAME = 24

async function followPage(artifact: string) {
  try {
    const page = await db.selectFrom('team_app').innerJoin('artifact', 'artifact.id', 'team_app.artifact').select(['artifact.agent_id', 'artifact.ver']).where('artifact.id', '=', artifact).whereRef('artifact.ver', '>', 'team_app.version').executeTakeFirst()
    if (page) await requestPublish({ bot: page.agent_id, artifact, version: page.ver, newer: true })
  } catch (error) {
    log.info({ event: 'app.draft_kept', artifact, reason: messageOf(error) })
  }
}

listen(({ name, target }) => { if (name === 'artifact.saved' && target) void followPage(target.id) })

export async function requestPublish({ bot, artifact, version, newer = false, held }: { bot: string | null; artifact: string; version: number; newer?: boolean; held?: { id: string; lease: string; resources: string } }) {
  const source = await db
    .selectFrom('artifact')
    .selectAll()
    .where('id', '=', artifact)
    .where('agent_id', 'is not distinct from', bot)
    .where('ver', '=', version)
    .where('access', '=', 'private')
    .where('entry', '=', 'index.html')
    .executeTakeFirst()
  if (!source) throw new HttpError(404, 'Use your own current private index.html draft.')
  const existing = await db.selectFrom('team_app').select(['id', 'title', 'version', 'release', 'resources']).where(held ? 'id' : 'artifact', '=', held?.id ?? artifact).executeTakeFirst()
  if (existing && !held && deployment(existing) === 'domain') throw new HttpError(409, 'The version before this one is still going live. Ask again once list_team_apps says it’s live.')
  const { code }: Deployment = JSON.parse(held?.resources ?? existing?.resources ?? '{}')
  const meta = JSON.parse(await artifactService.read({ botId: bot, artifact, ver: version }))
  const { files } = await artifactService.files({ botId: bot, artifact, ver: version })
  if (serverIn(files) === undefined && !code?.folder && (meta.files.length !== 1 || meta.files[0].size > APP_MB * 1024 * 1024)) throw new HttpError(400, `Use a single self-contained HTML file up to ${APP_MB} MB.`)
  if (!held && plain(source.title) !== existing?.title && plain(source.title).length > APP_NAME) throw new HttpError(400, `That name is too long to read under an icon. Give the page a title of 1 to 3 words, at most ${APP_NAME} characters, then ask again.`)
  const html = await artifactService.read({ botId: bot, artifact, ver: version, path: source.entry })
  const data = { version, html, title: plain(source.title), release: existing && !held && existing.version === version && !deployment(existing) ? existing.release : newToken('rev'), ...(held && { artifact, resources: held.resources }) }
  const id = existing?.id ?? newId('app')
  if (existing) {
    const changed = await db
      .updateTable('team_app')
      .set(data)
      .where('id', '=', id)
      .where('version', newer ? '<' : '<=', version)
      .where((eb) => (held ? eb('lease', '=', held.lease) : eb.or([unlocked(eb), eb('lease', 'like', 'git%')])))
      .returning('id')
      .executeTakeFirst()
    if (!changed) throw new HttpError(409, 'The app is publishing or has a newer draft.')
    await asks.close({ kind: 'publish_app', where: ({ appId, ver }) => appId === id && Number(ver) < version, status: 'expired', note: 'A newer version replaced it.' })
  } else {
    const owner = await db.selectFrom('agent').select('owner_id').where('id', '=', bot).executeTakeFirst()
    await insertApp({ id, bot: bot ?? '', owner: owner?.owner_id ?? null, artifact, slug: repoName({ title: source.title, id }), resources: '{}', ...data, viewers: [], live: null, lease: null, locked_until: null })
  }
  emit({ name: 'app.drafted', target: { type: 'team_app', id, version } })
  return { id, link: `App: ${publicAddress()}/bots/${bot}/a/${artifact}` }
}

// Only the bot's owner answers its asks, and only an admin publishes.
export async function mayAskToPublish(bot: string) {
  const owner = await db.selectFrom('agent').innerJoin('member', 'member.id', 'agent.owner_id').select('member.role').where('agent.id', '=', bot).where('member.removed_at', 'is', null).executeTakeFirst()
  return !!owner && owner.role !== 'member' && !!(await hosting())
}

export async function publishDraft({ actor, id, version }: { actor: Caller; id: string; version: number }) {
  const app = await db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirst()
  if (!app) throw new HttpError(404, 'This app was deleted.')
  if (app.version !== version) throw new HttpError(409, `Version ${app.version} is ready now. Publish that one instead.`)
  const host = await hostOf(app)
  if (app.live === version) return { url: 'https://' + host }
  const { sent, asked }: Deployment = JSON.parse(app.resources)
  const members = (await people().execute()).map((person) => person.email)
  const wanted = (sent?.ver === version ? asked : undefined) ?? app.viewers
  const viewers = wanted.filter((email) => members.includes(email))
  return publish(actor.id, id, app.release, host, viewers.length ? viewers : [actor.email])
}

export async function publishByHand({ actor, id, release, host, viewers, address }: { actor: string; id: string; release: string; host: string; viewers: string[]; address?: string }) {
  const result = await publish(actor, id, release, host, viewers, undefined, address)
  await asks.close({ kind: 'publish_app', where: ({ appId }) => appId === id, status: 'done', note: 'Published' })
  return result
}

export async function takeDown({ actor, id, remove }: { actor: Caller; id: string; remove: boolean }) {
  if (!isAdmin(actor)) throw new HttpError(403, 'Only an admin can take an app offline or delete it.')
  const app = await db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirst()
  if (app && remove) await deleteApp({ actor, id, release: app.release })
  else if (app?.live) await publish(actor.id, id, app.release, await hostOf(app), null)
}

async function hostOf({ slug, resources }: { slug: string; resources: string }) {
  return ((JSON.parse(resources) as Deployment).address ?? slug) + '.' + (await provider()).base
}

export async function botApps(bot: string) {
  const row = await hosting()
  const base = row && (JSON.parse(unseal(row.config)) as Saved).base
  const apps = await db.selectFrom('team_app').select(['id', 'title', ADDRESS, 'live', 'version', 'resources']).where('bot', '=', bot).orderBy('title').execute()
  return apps.map(({ id, title, slug, live, version, resources }) => ({
    id,
    title,
    draftVersion: version,
    liveVersion: live,
    url: live && base ? 'https://' + slug + '.' + base : null,
    keys: (JSON.parse(resources) as Deployment).server?.keys,
  }))
}

const SENDING = 'live'

function deployment({ release, resources, lease, locked_until }: { release: string; resources: string; lease?: string | null; locked_until?: Date | null }) {
  if (lease?.startsWith(SENDING) && locked_until && locked_until > new Date()) return 'domain' as const
  const { pending, failed }: Deployment = JSON.parse(resources)
  if (pending?.release === release) return pending.until > Date.now() ? 'domain' as const : 'failed' as const
  if (failed === release) return 'failed' as const
}

// Pages write their icon as base64, URL-encoded or raw. The phone draws the SVG's text, so every icon leaves here in one form.
export function iconOf(link: string): string {
  const at = link.indexOf(',')
  const body = link.slice(at + 1)
  const text = link.slice(0, at).endsWith(';base64') ? Buffer.from(body, 'base64').toString() : decoded(body)
  return `data:image/svg+xml,${encodeURIComponent(text)}`
}

function decoded(text: string): string {
  try { return decodeURIComponent(text) } catch { return text }
}

export async function listApps(actor: Caller) {
  const row = await hosting()
  const base = row ? (JSON.parse(unseal(row.config)) as Saved).base : null
  const owners = await teammates()
  const shown = <T extends { artifact: string | null; owner: string | null; icon: string | null }>({ artifact, owner, icon, ...app }: T) => ({ ...app, icon: icon && iconOf(icon), ...(artifact && { artifact }), owner: (owner && owners.get(owner)) || null })
  const query = db.selectFrom('team_app').select(['id', 'bot', 'owner', 'artifact', 'title', ADDRESS, 'version', 'live', 'release', 'resources', 'lease', 'locked_until', ICON]).orderBy('title')
  if (!isAdmin(actor)) {
    const viewer = actor.id
    const person = await people().where('member.id', '=', viewer).executeTakeFirst()
    const rows = await query.select('viewers').execute()
    const apps = rows.flatMap(({ viewers, resources, release, lease, locked_until, ...app }) => {
      if (app.owner === viewer) return [shown({ ...app, deployment: deployment({ resources, release, lease, locked_until }) })]
      const { members, publishedTitle }: Deployment = JSON.parse(resources)
      const index = members?.indexOf(viewer) ?? -1
      if (!base || !person || index < 0 || viewers[index] !== person.email || !app.live) return []
      return [{ ...shown(app), version: app.live, title: publishedTitle ?? (app.live === app.version ? app.title : 'Team app') }]
    })
    return { base: apps.length ? base : null, apps }
  }
  return { base, tokenPage: tokenPage(), apps: (await query.execute()).map(({ resources, lease, locked_until, ...app }) => shown({ ...app, deployment: deployment({ resources, release: app.release, lease, locked_until }) })) }
}

export async function review(id: string) {
  let reconnect = false
  let problem: string | undefined
  const synced = syncCode({ id }).catch(async (error) => {
    if (denied(error)) {
      const git = await gitAccess()
      reconnect = git.reconnect
      problem = git.problem
    }
    gitFailed(id)(error)
  })
  await Promise.race([synced, sleep(8000, undefined, { ref: false })])
  const page = await db.selectFrom('team_app').select('artifact').where('id', '=', id).executeTakeFirst()
  if (page?.artifact) await followPage(page.artifact)
  const app = await db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirst()
  if (!app) throw new HttpError(404, 'App not found.')
  const row = await hosting()
  const base = row ? (JSON.parse(unseal(row.config)) as Saved).base : null
  const members = await people().execute()
  const { pending, code, sent, asked, address, server, failed, why }: Deployment = JSON.parse(app.resources)
  const pushed = sent?.ver === app.version ? sent : undefined
  const notes = [
    problem,
    code?.refused,
    code?.tried && unsaved(app.live, code) && `Version ${app.live} isn’t in Git yet. OpenHut will try again.`,
    app.version !== app.live && code?.draft === app.version && 'This draft came from Git.',
    app.version !== app.live && code?.without === app.live && `The code in Git was edited without version ${app.live}, which is live now. Check that this draft still has its changes.`,
  ]
  const publishing = pending?.release === app.release && pending.until > Date.now()
  return {
    id,
    bot: app.bot,
    owner: (app.owner && (await teammates()).get(app.owner)) || null,
    artifact: app.artifact ?? undefined,
    files: await filesOf(app),
    note: (await noteOf(app)) || undefined,
    pushed: pushed?.by ?? null,
    title: app.title,
    html: app.html,
    server: (await sourceOf(app)) ?? null,
    keys: server?.keys ?? [],
    version: app.version,
    live: app.live,
    release: app.release,
    publishing,
    failed: failed === app.release,
    why: failed === app.release ? why : undefined,
    viewers: publishing ? pending.viewers : ((pushed && asked) ?? app.viewers),
    members: members.map((p) => p.email),
    host: base && (address ?? app.slug) + '.' + base,
    suggested: !address ? readable(app.title) : undefined,
    publishingHost: publishing ? pending.host : undefined,
    code: { remote: code?.remote ?? null, note: notes.filter(Boolean).join(' ') || null, reconnect },
  }
}

async function sourceOf({ bot, artifact, version }: { bot: string; artifact: string | null; version: number }) {
  if (!artifact) return
  const { files } = await artifactService.files({ botId: bot || null, artifact, ver: version }).catch(() => ({ files: [] }))
  return files.find((file) => file.path === SERVER_FILE)?.body.toString()
}

async function noteOf({ artifact, version }: { artifact: string | null; version: number }) {
  const saved = await db.selectFrom('artifact_version').select('note').where('artifact_id', '=', artifact ?? '').where('ver', '=', version).executeTakeFirst()
  return saved?.note
}

async function filesOf({ artifact, version }: { artifact: string | null; version: number }) {
  const { count } = await db
    .selectFrom('artifact_file')
    .select((eb) => eb.fn.countAll().as('count'))
    .where('artifact_id', '=', artifact)
    .where('from_ver', '<=', version)
    .where((eb) => eb.or([eb('to_ver', 'is', null), eb('to_ver', '>=', version)]))
    .executeTakeFirstOrThrow()
  return Number(count)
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

async function claim({ id, release, exclusive, lock = release ? 'lock' : 'git' }: { id: string; release?: string; exclusive?: boolean; lock?: string }) {
  const lease = newToken(lock)
  const app = await db
    .updateTable('team_app')
    .set({ lease, locked_until: sql<Date>`now() + interval '10 minutes'` })
    .where('id', '=', id)
    .where('release', '=', (eb) => (release ? eb.val(release) : eb.ref('release')))
    .where((eb) => (release && !exclusive ? eb.or([unlocked(eb), eb('lease', 'like', 'git%')]) : unlocked(eb)))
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
  if (!head && code?.remote && !(await git.find(app.slug))) resources.code = { ...code, remote: undefined, next: undefined, ver: undefined }
  else if (ours) resources.code = { ...code, ...ours, next: undefined }
  else if (head !== code?.head && !code?.deploys) return head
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
  const artifact = await db.selectFrom('artifact').select(['ver', 'access']).where('id', '=', app.artifact).where('agent_id', 'is not distinct from', app.bot || null).executeTakeFirst()
  if (!app.artifact || artifact?.access !== 'private') {
    const refused = 'The code changed in Git, but the draft here is shared or gone. Make it private, then reopen this.'
    resources.code = { ...code, head: undefined, next: undefined, refused }
    await save()
    return refused
  }
  const from = { botId: app.bot || null, artifact: app.artifact }
  const { files }: { files: { path: string }[] } = JSON.parse(await artifactService.read({ ...from, ver: artifact.ver }))
  const remove = files.map((file) => file.path).filter((path) => path !== 'index.html')
  const kept = !remove.length && (await artifactService.read({ ...from, path: 'index.html' })) === html
  const { ver } = kept
    ? artifact
    : await artifactService.publish({ ...from, createdBy: app.owner ?? '', ver: artifact.ver, note: 'Edited in Git', files: [{ path: 'index.html', text: html }], remove })
  const taken = { ...read, ver, draft: ver, without: (unsaved(app.live, read) && app.live) || code?.without }
  await requestPublish({ bot: from.botId, artifact: app.artifact, version: ver, held: { id: app.id, lease, resources: JSON.stringify({ ...resources, code: taken }) } })
  resources.code = taken
  return 'The code changed in Git. Reopen the app to review it.'
}

async function saveInGit({ app, resources, save, config }: Held) {
  const { live } = app
  const { code } = resources
  if (!live || !app.artifact || !unsaved(live, code)) return
  const from = { botId: app.bot || null, artifact: app.artifact, ver: live }
  const git = repos(config)
  const version = await db.selectFrom('artifact_version').select(['title', 'note']).where('artifact_id', '=', app.artifact).where('ver', '=', live).executeTakeFirst()
  const bot = await db.selectFrom('agent').select('name').where('id', '=', app.bot).executeTakeFirst()
  const title = version?.title ?? app.title
  const { files } = await artifactService.files(from)
  const folder = code?.folder || files.length > 1
  const deploys = code?.deploys || files.length > 1
  const saved = await git.commit({
    name: app.slug,
    title,
    bot: bot?.name ?? 'OpenHut',
    message: version?.note || title,
    html: live === app.version ? app.html : await artifactService.read({ ...from, path: 'index.html' }),
    files: folder ? files : undefined,
    head: deploys ? await git.head(app.slug) : code?.head,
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
  resources.code = { ...saved, ver: live, pushed: code?.pushed, deploys, folder }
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
    if (due || (!code?.deploys && (pushed !== code?.pushed || (!pushed && code?.head)))) await syncCode({ id, pushed }).catch(gitFailed(id))
  }
}

export async function publish(actor: string, id: string, release: string, host: string, viewers: string[] | null, resume?: Pending, address?: string) {
  const config = await provider()
  const claimed = await claim({ id, release, lock: viewers ? SENDING : undefined })
  if (!claimed) throw new HttpError(409, 'This app changed, or someone else is publishing it. Reopen the app and try again.')
  const { app, resources, update, save, free } = claimed
  if (viewers) emit({ name: 'app.publishing', target: { type: 'team_app', id } })
  const held = { ...claimed, config }
  let attempted = false
  try {
    const original = (resources.address ?? app.slug) + '.' + config.base
    if (!resume && original !== host) throw new HttpError(409, 'The destination changed.')
    const target = address ? address + '.' + config.base : host
    const worker = cloudflare(config).worker('oh-' + id.replace('_', '-'), target)
    const pending = resources.pending
    if (resume && (!pending || pending.host !== target || pending.until !== resume.until || pending.until <= Date.now())) return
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
        .where('agent_id', 'is not distinct from', app.bot || null)
        .where('access', '=', 'private')
        .executeTakeFirst()
      if (!app.artifact || !current || (!resume && current.ver !== app.version)) throw new HttpError(409, 'This isn’t the newest private draft. Reopen the app and try again.')
      const ids = viewers.map(email => members.find(m => m.email === email)!.id)
      if (resume && ids.some((value, i) => resume.members[i] !== value)) throw new HttpError(403, 'The people with access changed.')
      const { files } = await artifactService.files({ botId: app.bot || null, artifact: app.artifact, ver: app.version })
      const server = serverIn(files)
      const site = resources.code?.folder || server !== undefined ? files.filter((file) => file.path !== SERVER_FILE) : undefined
      const label = address ?? target.split('.')[0]!
      if (target !== label + '.' + config.base) throw new HttpError(409, 'The destination changed.')
      const reserved = target !== original && await chooseAddress({ db, id, name: label })
      attempted = true
      delete resources.failed
      const deployed = await worker.deploy(resources, save, { title: app.title, release, html: app.html, files: site, server, viewers }, original).catch(async (error) => {
        if (reserved && !resources.links?.some((link) => link.host === target && link.access)) {
          await db.deleteFrom('team_app_address').where('app', '=', id).where('name', '=', label).execute()
        }
        throw error
      })
      if (!deployed) {
        resources.pending = resume ?? { actor, release, host: target, viewers, members: ids, until: Date.now() + 45 * 60_000 }
        await save()
        schedule(id)
        return { publishing: true }
      }
      delete resources.pending
      if (target !== original) resources.address = label
      delete resources.asked
      if (resources.sent?.ver === app.version) resources.code = { ...resources.code, head: resources.sent.commit, ver: app.version }
      resources.active = release
      resources.members = ids
      resources.publishedTitle = app.title
    } else await worker.close(resources, save)
    await update()
      .set({ resources: JSON.stringify(resources), viewers: viewers ?? [], live: viewers ? app.version : null, release: newToken('rev') })
      .returning('id')
      .executeTakeFirstOrThrow()
    emit({ name: viewers ? 'app.published' : 'app.unpublished', actor: { id: actor }, target: { type: 'team_app', id, version: app.version } })
    await free()
    if (viewers && unsaved(app.version, resources.code)) void syncCode({ id }).catch(gitFailed(id))
    return { url: viewers ? 'https://' + target : null }
  } catch (error) {
    if (attempted || resume) {
      resources.failed = release
      resources.why = error instanceof HttpError ? error.message : undefined
      delete resources.pending
      await update().set({ resources: JSON.stringify(resources) }).execute()
      emit({ name: 'app.publish_failed', target: { type: 'team_app', id } })
    }
    throw error
  } finally {
    await free()
    if (app.artifact) void followPage(app.artifact)
  }
}

export async function gitAccess() {
  const registered = await gitRegistered()
  if (registered === false) return { reconnect: false, problem: 'The OpenHut operator needs to enable Artifacts Read and Write on the Cloudflare OAuth client. Reconnecting won’t give you Git access until then.' }
  if (!registered) return { reconnect: false, problem: 'OpenHut couldn’t check Git permissions with Cloudflare. Try again before reconnecting.' }
  return { reconnect: true }
}

const needsGit = async (error: unknown): Promise<never> => {
  if (!denied(error)) throw error
  const { problem } = await gitAccess()
  throw new HttpError(409, problem ?? 'Cloudflare supports Git, but the team hasn’t granted access. An admin reconnects Cloudflare once under Apps in OpenHut and approves Artifacts Read and Write.')
}

async function managed({ actor, id }: { actor: Caller; id: string }) {
  const app = await db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirst()
  if (!app) throw new HttpError(404, 'App not found.')
  if (!isAdmin(actor) && app.owner !== actor.id) throw new HttpError(403, 'Only the app’s owner or an admin can do that.')
  return app
}

export async function createApp({ actor, name }: { actor: Caller; name: string }) {
  const id = newId('app')
  const title = plain(name)
  const slug = repoName({ title, id })
  const { remote } = await repos(await provider()).open({ name: slug, title }).catch(needsGit)
  const resources: Deployment = { code: { remote, deploys: true } }
  await insertApp({ id, bot: '', owner: actor.id, artifact: null, slug, title, version: 0, html: '', release: newToken('rev'), viewers: [], live: null, resources: JSON.stringify(resources), lease: null, locked_until: null })
  emit({ name: 'app.created', actor, target: { type: 'team_app', id } })
  return { id, title }
}

export async function deleteApp({ actor, id, release }: { actor: Caller; id: string; release: string }) {
  const claimed = await claim({ id, release, exclusive: true })
  if (!claimed) throw new HttpError(409, 'This app changed or is busy. Refresh Apps and try again.')
  const { app, resources, lease, save, free } = claimed
  try {
    if (resources.created || resources.server) {
      const config = await provider()
      const worker = cloudflare(config).worker('oh-' + id.replace('_', '-'), (resources.address ?? app.slug) + '.' + config.base)
      await worker.close(resources, save).catch(() => {
        throw new HttpError(424, 'Cloudflare couldn’t take this app offline. Check the connection and try again.')
      })
    }
    const cleanup = await db.transaction().execute(async (tx) => {
      await tx.deleteFrom('team_app').where('id', '=', id).where('lease', '=', lease).returning('id').executeTakeFirstOrThrow()
      if (app.artifact) return artifactService.drop({ tx, id: app.artifact, draft: app.version })
    })
    await cleanup?.()
    for (const kind of ['publish_app', 'unpublish_app']) await asks.close({ kind, where: ({ appId }) => appId === id, status: 'expired', note: 'The app was deleted.' })
    emit({ name: 'app.deleted', actor, target: { type: 'team_app', id } })
    return deleted({ id, object: 'team_app' })
  } catch (error) {
    await free()
    throw error
  }
}

export async function writeKey({ actor, id }: { actor: Caller; id: string }) {
  const { slug, title } = await managed({ actor, id })
  return repos(await provider()).key({ name: slug, title }).catch(needsGit)
}

export async function summary({ actor, id }: { actor: Caller; id: string }) {
  const { base, apps } = await listApps(actor)
  const app = apps.find((each) => each.id === id)
  if (!app) throw new HttpError(404, 'That app doesn’t exist, or you can’t open it.')
  const { url, status, step } = appState(app, base)
  const row = await managed({ actor, id }).catch(() => undefined)
  if (!row) return { id, title: app.title, url, status, owner: app.owner, bot: app.bot, canDeploy: false }
  const { code }: Deployment = JSON.parse(row.resources)
  return { id, title: app.title, url, status, step, owner: app.owner, bot: app.bot, canDeploy: true, commit: row.live && code?.ver === row.live ? code.head : undefined, people: row.viewers }
}

export async function appSnapshot({ actor, id, write }: { actor: Caller; id: string; write?: Replacement }) {
  const app = await managed({ actor, id })
  const { database, active, members }: Deployment = JSON.parse(app.resources)
  const index = members?.indexOf(actor.id) ?? -1
  if (app.owner !== actor.id || !app.live || !database || !active || index < 0 || app.viewers[index] !== actor.email) {
    throw new HttpError(403, 'Only the owner with access to the live app can manage a private snapshot.')
  }
  const verify = async () => {
    const person = await people().where('member.id', '=', actor.id).executeTakeFirst()
    if (person?.email !== actor.email) throw new HttpError(403, 'The app owner needs an active account with a verified email.')
  }
  await verify()
  const store = { query: cloudflare(await provider()).query, database, release: active, email: actor.email }
  if (!write) return privateSnapshot(store)
  const held = await claim({ id, release: app.release, exclusive: true })
  if (!held) throw new HttpError(409, 'The app is changing. Check app_snapshot_info and try again.')
  try {
    const result = await privateSnapshot(store, {
      expected: write.expected,
      load: async () => {
        const snapshot = await write.load()
        await verify()
        return snapshot
      },
    })
    emit({ name: 'app.snapshot_saved', actor, target: { type: 'team_app', id } })
    return result
  } finally {
    await held.free()
  }
}

export async function assignBot({ actor, id, bot }: { actor: Caller; id: string; bot: string }) {
  const app = await managed({ actor, id })
  if (bot) await botService.requireUse({ actor, id: bot })
  await db.transaction().execute(async (tx) => {
    if (app.artifact) await tx.updateTable('artifact').set({ agent_id: bot || null }).where('id', '=', app.artifact).execute()
    await tx.updateTable('team_app').set({ bot }).where('id', '=', id).execute()
  })
  emit({ name: 'app.updated', actor, target: { type: 'team_app', id } })
  return { id, bot }
}

removal.on(async (bot) => {
  await db.updateTable('team_app').set({ bot: '' }).where('bot', '=', bot).execute()
})

async function claimSoon(id: string) {
  for (let tries = 0; tries < 20; tries++) {
    const claimed = await claim({ id })
    if (claimed) return claimed
    await sleep(500)
  }
  throw new HttpError(409, 'Someone else is publishing this app. Try again in a minute.')
}

export async function setAppKey({ actor, id, name, value }: { actor: Caller; id: string; name: string; value: string }) {
  await managed({ actor, id })
  const config = await provider()
  const { resources, save, free } = await claimSoon(id)
  try {
    await cloudflare(config).worker('oh-' + id.replace('_', '-'), '').code(resources, save).setKey({ key: name, value })
    emit({ name: 'app.updated', actor, target: { type: 'team_app', id } })
    return { id, keys: resources.server?.keys ?? [] }
  } finally {
    await free()
  }
}

export async function botApp({ bot, id }: { bot: string; id: string }) {
  const app = await db.selectFrom('team_app').select(['id', 'title', ADDRESS, 'live', 'resources']).where('id', '=', id).where('bot', '=', bot).executeTakeFirst()
  if (!app) throw new HttpError(404, 'You don’t look after that app. list_team_apps has the ids of yours.')
  return app
}

// What a draft reads: the live app's data as its bot sees it, so only for someone who can open the live app and change its bot.
export async function liveData({ actor, artifact, path }: { actor: Caller; artifact: string; path: string }) {
  const app = await db.selectFrom('team_app').select([ADDRESS, 'bot', 'live', 'viewers', 'resources']).where('artifact', '=', artifact).executeTakeFirst()
  const { server }: Deployment = JSON.parse(app?.resources ?? '{}')
  if (!app?.live || !server?.running) throw new HttpError(409, 'This app has no live data yet. It has some once it’s published.')
  if (!app.viewers.includes(actor.email)) throw new HttpError(403, 'Only people who can open the live app see its data here.')
  if (app.bot) await botService.requireOwner({ actor, id: app.bot })
  else if (!isAdmin(actor)) throw new HttpError(403, 'Only an admin sees this app’s data here.')
  return callApp({ method: 'GET', path, host: app.slug + '.' + (await provider()).base, token: server.token })
}

export const appTitle = async ({ bot, id }: { bot: string; id: string }) => (await botApp({ bot, id })).title

const MAX_ANSWER = 50_000

export async function useApp({ bot, id, ...call }: { bot: string; id: string } & AppCall) {
  const { slug, live, resources } = await botApp({ bot, id })
  const { server }: Deployment = JSON.parse(resources)
  if (!live || !server?.running) throw new HttpError(409, 'This app has no live server code to call. Add _server.js, then an admin publishes it.')
  const { base } = await provider()
  const said = await callApp({ ...call, host: slug + '.' + base, token: server.token })
  log.info({ event: 'app.called', app: id, bot, method: call.method, status: said.status })
  return { ...said, text: said.text.length > MAX_ANSWER ? said.text.slice(0, MAX_ANSWER) + '\n[Cut. Ask the app for less.]' : said.text }
}

export async function deployCommit({ actor, id, commit, people: asked, from }: { actor: Caller; id: string; commit: string; people?: string[]; from: string }) {
  const { slug, live, viewers: before, resources } = await managed({ actor, id })
  const config = await provider()
  const members = (await people().execute()).map((person) => person.email)
  const viewers = [...new Set(asked ?? (live ? before : [actor.email]))]
  const stranger = viewers.find((email) => !members.includes(email))
  if (stranger) throw new HttpError(400, stranger + ' isn’t a teammate with a verified email, so the app can’t open for them.', { param: 'people' })
  const built = await repos(config).built({ name: slug, commit }).catch(needsGit)
  if ('refused' in built) throw new HttpError(400, built.refused, { param: 'commit' })
  serverIn(built.files)
  const { release, version } = await saveDraft({ actor, id, commit, viewers, from, ...built })
  if (!isAdmin(actor)) return { id, version, status: 'waiting', review: `${publicAddress()}/apps?open=team-apps&id=${id}` }
  const host = ((JSON.parse(resources) as Deployment).address ?? slug) + '.' + config.base
  const { publishing } = (await publish(actor.id, id, release, host, viewers)) ?? {}
  return { id, version, status: publishing ? 'publishing' : 'live', url: 'https://' + host }
}

async function saveDraft({ actor, id, commit, viewers, from, files, folder }: { actor: Caller; id: string; commit: string; viewers: string[]; from: string; files: AppFile[]; folder: boolean }) {
  const { app, lease, resources, free } = await claimSoon(id)
  try {
    if (deployment(app) === 'domain') throw new HttpError(409, 'This app is already publishing. Check its status in Apps or with read_app.')
    const bot = app.bot || null
    const old = app.artifact ? (await artifactService.files({ botId: bot, artifact: app.artifact })).files : []
    const sent = new Set(files.map((file) => file.path))
    const { id: artifact, ver } = await artifactService.publish({
      botId: bot,
      createdBy: app.owner ?? actor.id,
      artifact: app.artifact ?? undefined,
      title: app.artifact ? undefined : app.title,
      note: 'Commit ' + commit.slice(0, 7),
      files,
      remove: old.map((file) => file.path).filter((path) => !sent.has(path)),
    })
    const who = (await teammates()).get(actor.id)?.name ?? actor.email
    const taken: Deployment = {
      ...resources,
      code: { ...resources.code, deploys: true, folder },
      sent: { ver, commit, by: `${who} pushed ${files.length === 1 ? 'it' : 'them'} with ${from}.` },
      asked: viewers,
    }
    await requestPublish({ bot, artifact, version: ver, held: { id, lease, resources: JSON.stringify(taken) } })
    const { release } = await db.selectFrom('team_app').select('release').where('id', '=', id).executeTakeFirstOrThrow()
    return { release, version: ver }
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
