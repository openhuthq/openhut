import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { typeOf } from '../artifacts/service.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { serverCode, type ServerCode } from './server-code.ts'

const gateway = readFileSync(new URL('./gateway.js', import.meta.url), 'utf8')
const closed = 'export default {fetch(){return new Response("Offline",{status:403})}}'
export type Hosting = { account: string; zone: string; base: string; issuer: string; token: string }
export const APP_MB = 5
const FREE_DATABASES = 10

export type AppFile = { path: string; body: Buffer }
export type Release = { title: string; html: string; files?: AppFile[]; server?: string; release: string; viewers: string[] }
export type Team = { name?: string; website?: string; ours: Set<string | undefined> }
type Link = { host: string; access?: string; domain?: string; live?: boolean }
export type Resources = { links?: Link[]; active?: string; members?: string[]; access?: string; database?: string; domain?: string; created?: boolean; server?: ServerCode }

export class Rejected extends HttpError {
  readonly upstream: number
  readonly code?: number

  constructor(message: string, upstream: number, code?: number) {
    super(424, message)
    this.upstream = upstream
    this.code = code
  }
}

export const refused = (error: unknown) => error instanceof Rejected && error.upstream < 500 && error.upstream !== 429

export function cloudflareApi(token: string) {
  async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const multipart = body instanceof FormData
    const response = await fetch('https://api.cloudflare.com/client/v4' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + token, ...(multipart ? {} : { 'Content-Type': 'application/json' }) },
      body: multipart ? body : JSON.stringify(body),
    }).catch(() => {
      throw new HttpError(424, 'Cloudflare did not respond. Check the connection and retry.')
    })
    if (response.ok && response.headers.get('content-type') === 'application/octet-stream') return Buffer.from(await response.arrayBuffer()) as T
    const result = (await response.json().catch(() => {
      throw new HttpError(424, 'Cloudflare returned an unexpected response. Retry the request.')
    })) as { success: boolean; result: T; errors?: { code: number }[] }
    if (!response.ok || !result.success) {
      // Keep upstream errors out of proxy-generated 5xx pages. Never include a token, URL or response body.
      const operation = path.split('?')[0]!.split('/').slice(3, 5).join('/')
      throw new Rejected(
        'Cloudflare rejected ' +
          method +
          ' ' +
          operation +
          ' (' +
          response.status +
          ', ' +
          (result.errors?.[0]?.code ?? 'unknown') +
          '). Check the account and token permissions.',
        response.status,
        result.errors?.[0]?.code,
      )
    }
    return result.result
  }

  return api
}

export function signInPage({ token, account }: { token: string; account: string }) {
  const root = '/accounts/' + account + '/access/'
  const api = cloudflareApi(token)
  const providers = () => api<{ type: string; name: string; config?: { restrict_to_account_members?: boolean } }[]>(root + 'identity_providers')

  async function shared(ours: Team['ours']) {
    for (let page = 1; page <= 20; page++) {
      const apps = await api<{ id: string; type: string }[]>(root + 'apps?page=' + page)
      if (!apps.length) return false
      if (apps.some((app) => app.type !== 'app_launcher' && !ours.has(app.id))) return true
    }
    return true
  }

  async function missing({ ours }: Team) {
    const [org, list, others] = await Promise.all([
      api<{ login_design?: Record<string, string> }>(root + 'organizations'),
      providers(),
      shared(ours),
    ])
    return {
      design: !Object.values(org.login_design ?? {}).some(Boolean),
      codes: !others && !list.some((p) => p.type === 'onetimepin'),
      others,
    }
  }

  async function offer(team: Team) {
    const found = await missing(team)
    return found.design || found.codes ? found : null
  }

  async function look({ name, website }: Team) {
    // Cloudflare names an account after its address, like frosty-thunder-82f3, and the page shows that as its heading.
    const org = await api<{ name?: string; auth_domain: string }>(root + 'organizations')
    const unnamed = !org.name || [org.auth_domain, org.auth_domain.split('.')[0]].includes(org.name)
    const page = (logo_path?: string) => ({ ...(unnamed && name && { name }), login_design: { background_color: '#f4f4f6', text_color: '#0b0b0c', logo_path } })
    if (!website) return page()
    const logo = 'https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=128&url=' + encodeURIComponent(website)
    const icon = await fetch(logo, { signal: AbortSignal.timeout(5000) })
    if (!icon.ok && (icon.status !== 404 || !name)) throw new HttpError(424, 'The website icon is unavailable.')
    return page(icon.ok ? logo : undefined)
  }

  async function set(team: Team, write: string) {
    const { design, codes } = await missing(team)
    const change = cloudflareApi(write)
    const [page, code] = await Promise.allSettled([
      design && look(team).then((body) => change(root + 'organizations', 'PATCH', body)),
      codes && change(root + 'identity_providers', 'POST', { name: 'One-time PIN login', type: 'onetimepin', config: {} }),
    ])
    const broke = [page, code].find((part) => part.status === 'rejected' && !refused(part.reason))
    if (broke?.status === 'rejected') throw broke.reason
    if (page.status === code.status) return page.status === 'fulfilled' ? null : 'none'
    if (page.status === 'fulfilled') return design ? 'design' : 'none'
    return codes ? 'codes' : 'none'
  }

  async function ways() {
    return (await providers()).map(({ type, name, config }) => {
      if (type === 'onetimepin') return 'an email code'
      if (type === 'cloudflare') return config?.restrict_to_account_members ? 'a login to your Cloudflare account' : 'a Cloudflare account'
      return name || type
    })
  }

  return { offer, set, ways }
}

export function cloudflare(config: Hosting) {
  const { account, zone, base, issuer, token } = config
  const root = '/accounts/' + account
  const api = cloudflareApi(token)

  async function check() {
    const z = await api<{ name: string; status: string; account: { id: string } }>('/zones/' + zone)
    if (z.status !== 'active' || z.account.id !== account || !base.endsWith('.' + z.name)) {
      throw new HttpError(400, 'Choose an active zone in this account and a subdomain below it.')
    }
    await api(root + '/d1/database?per_page=10')
    await api(root + '/workers/domains')
    // Access can use its built-in login even when no custom providers are listed.
    await api(root + '/access/identity_providers')
    const certs = await fetch(issuer + '/cdn-cgi/access/certs', { redirect: 'error', signal: AbortSignal.timeout(10000) }).catch(() => {
      throw new HttpError(400, 'Check your Cloudflare Zero Trust team name.')
    })
    if (!certs.ok || !((await certs.json()) as { keys?: unknown[] }).keys?.length) throw new HttpError(400, 'Set up Cloudflare Access first.')
  }

  async function query<Row = unknown>(database: string, sql: string, params: string[] = []) {
    const result = await api<{ success: boolean; results: Row[] }[]>(root + '/d1/database/' + database + '/query', 'POST', { sql, params })
    if (!result[0]?.success) throw new HttpError(424, 'Cloudflare could not prepare the app database.')
    return result[0].results
  }

  // A disconnected publisher must never turn an old membership list into indefinite access.
  async function renew(database: string, release: string, viewers: string[]) {
    await query(database, 'INSERT OR REPLACE INTO grants (release, viewers, expires) VALUES (?, ?, unixepoch() + 900)', [
      release,
      JSON.stringify(viewers),
    ])
  }

  function worker(name: string, host: string) {
    const path = root + '/workers/scripts/' + name
    async function assets(files: AppFile[]) {
      const hashed = files.map((file) => ({ ...file, hash: createHash('sha256').update(extname(file.path)).update(file.body).digest('hex').slice(0, 32) }))
      const manifest = Object.fromEntries(hashed.map(({ path: at, hash, body }) => ['/' + at, { hash, size: body.length }]))
      const session = await api<{ jwt: string; buckets?: string[][] }>(path + '/assets-upload-session', 'POST', { manifest })
      let { jwt } = session
      for (const bucket of session.buckets ?? []) {
        const form = new FormData()
        for (const hash of bucket) {
          const file = hashed.find((each) => each.hash === hash)
          if (file) form.set(hash, new Blob([file.body.toString('base64')], { type: typeOf(file.path) }), hash)
        }
        jwt = (await cloudflareApi(session.jwt)<{ jwt?: string } | null>(root + '/workers/assets/upload?base64=true', 'POST', form))?.jwt ?? jwt
      }
      return { jwt, config: { run_worker_first: true, not_found_handling: 'none' } }
    }

    async function upload(script: string, database?: string, files?: AppFile[], server?: object) {
      const form = new FormData()
      form.set(
        'metadata',
        JSON.stringify({
          main_module: 'index.js',
          compatibility_date: '2026-06-01',
          bindings: [...(database ? [{ type: 'd1', name: 'DB', id: database }] : []), ...(files ? [{ type: 'assets', name: 'ASSETS' }] : []), ...(server ? [server] : [])],
          ...(files && { assets: await assets(files) }),
        }),
      )
      form.set('index.js', new Blob([script], { type: 'application/javascript+module' }), 'index.js')
      await api(path, 'PUT', form)
    }

    async function routesOff() {
      await api(path + '/subdomain', 'POST', { enabled: false, previews_enabled: false })
      const state = await api<{ enabled: boolean; previews_enabled: boolean }>(path + '/subdomain')
      if (state.enabled !== false || state.previews_enabled !== false) throw new HttpError(424, 'This app still has a public address in Cloudflare. Try again.')
    }

    async function ready() {
      const probe = await fetch('https://' + host + '/', { redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch(() => undefined)
      const location = probe?.headers.get('location')
      return probe?.status === 302 && !!location && URL.canParse(location, 'https://' + host) && new URL(location, 'https://' + host).origin === issuer
    }

    async function full(error: unknown): Promise<never> {
      const databases = await api<unknown[]>(root + '/d1/database?per_page=' + FREE_DATABASES)
      if (databases.length < FREE_DATABASES) throw error
      throw new HttpError(409, `Cloudflare didn’t make a database for this app. A free Cloudflare account holds ${FREE_DATABASES}, and each app uses one. Delete one there or upgrade the account, then try again.`)
    }

    function code(resources: Resources, save: (state: Resources) => Promise<void>) {
      const state = resources.server ??= { keys: [] }
      return serverCode({ api, root, app: name, state, save: () => save(resources) })
    }

    async function deploy(resources: Resources, save: (state: Resources) => Promise<void>, { files, server, ...release }: Release, original = host) {
      const target = host
      const attached = server === undefined ? undefined : await code(resources, save).deploy(server)
      const links = resources.links ??= []
      if (resources.access || resources.domain) {
        links.push({ host: original, access: resources.access, domain: resources.domain, live: !!resources.active })
        delete resources.access
        delete resources.domain
      }
      let selected = links.find((link) => link.host === target)
      if (!selected) {
        selected = { host: target }
        links.push(selected)
      }
      async function bind(link: Link) {
        const { host } = link
        const taken = () => new HttpError(409, host + ' is already in use. Choose another address.')
        if (!link.domain) {
          const dns = await api<unknown[]>('/zones/' + zone + '/dns_records?name=' + encodeURIComponent(host))
          if (dns.length) throw taken()
          const domains = await api<{ hostname: string }[]>(root + '/workers/domains?hostname=' + encodeURIComponent(host))
          if (domains.some((d) => d.hostname === host)) throw taken()
        }
        if (!link.access) {
          const existing = await api<{ domain: string }[]>(root + '/access/apps?domain=' + encodeURIComponent(host))
          if (existing.some((a) => a.domain === host || a.domain?.startsWith(host + '/'))) throw taken()
        }
        const appPath = root + '/access/apps'
        const policy = { name, decision: 'allow', precedence: 1, include: release.viewers.map((email) => ({ email: { email } })) }
        if (link.access) {
          const prior = await api<{ domain: string }>(appPath + '/' + link.access)
          if (prior.domain !== host) throw new HttpError(409, 'This app’s Access application in Cloudflare moved away from ' + host + '. Set it back there, then try again.')
        }
        const access = await api<{ id: string; aud: string }>(
          link.access ? appPath + '/' + link.access : appPath,
          link.access ? 'PUT' : 'POST',
          { name: release.title, type: 'self_hosted', domain: host, session_duration: '1h', app_launcher_visible: false, policies: [policy, ...(attached?.policies ?? [])] },
        )
        if (!access.id || !access.aud) throw new HttpError(424, 'Cloudflare Access did not confirm the application.')
        link.access = access.id
        await save(resources)
        const aud = access.aud
        if (!resources.created) {
          await upload(closed)
          resources.created = true
          await save(resources)
        }
        if (host === target) await routesOff()
        if (!link.domain) {
          const domain = await api<{ id: string }>(root + '/workers/domains', 'PUT', {
            hostname: host,
            service: name,
            environment: 'production',
            zone_id: zone,
            previews_enabled: false,
          })
          if (!domain.id) throw new HttpError(424, 'Cloudflare did not confirm the app address.')
          link.domain = domain.id
          await save(resources)
        }
        const domain = await api<{ hostname: string; service: string }>(root + '/workers/domains/' + link.domain)
        if (domain.hostname !== host || domain.service !== name) throw new HttpError(409, host + ' points to something else in Cloudflare now. Set it back there, then try again.')
        return { host, aud }
      }
      const { aud } = await bind(selected)
      if (!await ready()) return false
      const aliases = []
      for (const link of links) {
        if (link !== selected && link.live) aliases.push(await bind(link))
      }
      if (!resources.database) {
        const database = await api<{ uuid: string }>(root + '/d1/database', 'POST', { name }).catch(full)
        resources.database = database.uuid
        await save(resources)
      }
      await query(resources.database, 'CREATE TABLE IF NOT EXISTS state (owner TEXT PRIMARY KEY, value TEXT NOT NULL)')
      await query(resources.database, 'CREATE TABLE IF NOT EXISTS shared (id INTEGER PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL)')
      await query(
        resources.database,
        'CREATE TABLE IF NOT EXISTS grants (release TEXT PRIMARY KEY, viewers TEXT NOT NULL, expires INTEGER NOT NULL)',
      )
      await query(resources.database, 'DELETE FROM grants WHERE expires <= unixepoch()')
      const settings = JSON.stringify({ ...release, ...(files && { html: null }), host, issuer, aud, aliases, bot: attached?.bot })
      await renew(resources.database, release.release, release.viewers)
      await upload('const SETTINGS = ' + settings + '\n' + gateway, resources.database, files, attached?.binding)
      if (!attached && resources.server?.running) await code(resources, save).stop()
      if (await routesOff().then(ready, () => false)) {
        selected.live = true
        return true
      }
      await upload(closed)
      return false
    }

    async function close(resources: Resources, save: (state: Resources) => Promise<void>) {
      if (resources.created) await upload(closed)
      if (resources.server) await code(resources, save).stop()
    }

    return { deploy, ready, close, code }
  }
  return { check, worker, renew, query }
}
