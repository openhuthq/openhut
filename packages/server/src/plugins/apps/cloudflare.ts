import { readFileSync } from 'node:fs'
import { HttpError } from '../../server/platform/http-error.ts'

const gateway = readFileSync(new URL('./gateway.js', import.meta.url), 'utf8')
const closed = 'export default {fetch(){return new Response("Offline",{status:403})}}'
export type Hosting = { account: string; zone: string; base: string; issuer: string; token: string }
export type Release = { html: string; release: string; viewers: string[] }
export type Resources = { active?: string; members?: string[]; access?: string; database?: string; domain?: string; created?: boolean }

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
    const result = (await response.json().catch(() => {
      throw new HttpError(424, 'Cloudflare returned an unexpected response. Retry the request.')
    })) as { success: boolean; result: T; errors?: { code: number }[] }
    if (!response.ok || !result.success) {
      // Keep upstream errors out of proxy-generated 5xx pages. Never include a token, URL or response body.
      const operation = path.split('?')[0]!.split('/').slice(3, 5).join('/')
      throw new HttpError(
        424,
        'Cloudflare rejected ' +
          method +
          ' ' +
          operation +
          ' (' +
          response.status +
          ', ' +
          (result.errors?.[0]?.code ?? 'unknown') +
          '). Check the account and token permissions.',
      )
    }
    return result.result
  }

  return api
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

  async function query(database: string, sql: string, params: string[] = []) {
    const result = await api<{ success: boolean }[]>(root + '/d1/database/' + database + '/query', 'POST', { sql, params })
    if (!result[0]?.success) throw new HttpError(424, 'Cloudflare could not prepare the app database.')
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
    async function upload(script: string, database?: string) {
      const form = new FormData()
      form.set(
        'metadata',
        JSON.stringify({
          main_module: 'index.js',
          compatibility_date: '2026-06-01',
          bindings: database ? [{ type: 'd1', name: 'DB', id: database }] : [],
        }),
      )
      form.set('index.js', new Blob([script], { type: 'application/javascript+module' }), 'index.js')
      await api(path, 'PUT', form)
    }

    async function routesOff() {
      await api(path + '/subdomain', 'POST', { enabled: false, previews_enabled: false })
      const state = await api<{ enabled: boolean; previews_enabled: boolean }>(path + '/subdomain')
      if (state.enabled !== false || state.previews_enabled !== false) throw new HttpError(424, 'Disable public Worker and preview URLs first.')
    }

    async function verifyAccess() {
      const probe = await fetch('https://' + host + '/', { redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch(() => undefined)
      const location = probe?.headers.get('location')
      if (probe?.status !== 302 || !location || new URL(location, 'https://' + host).origin !== issuer) {
        throw new HttpError(409, 'Waiting for HTTPS and Cloudflare Access on ' + host + '. Wait a moment, then retry publishing.')
      }
    }

    async function deploy(resources: Resources, save: (state: Resources) => Promise<void>, release: Release) {
      if (!resources.domain) {
        const dns = await api<unknown[]>('/zones/' + zone + '/dns_records?name=' + encodeURIComponent(host))
        if (dns.length) throw new HttpError(409, 'This hostname already has DNS records. Choose another address.')
      }
      if (!resources.access) {
        const existing = await api<{ domain: string }[]>(root + '/access/apps?domain=' + encodeURIComponent(host))
        if (existing.some((a) => a.domain === host)) throw new HttpError(409, 'This hostname already has an Access application.')
      }
      const appPath = root + '/access/apps'
      const policy = { name, decision: 'allow', precedence: 1, include: release.viewers.map((email) => ({ email: { email } })) }
      if (resources.access) {
        const prior = await api<{ domain: string; name: string }>(appPath + '/' + resources.access)
        if (prior.domain !== host || prior.name !== name) throw new HttpError(409, 'The Access application changed.')
      }
      const access = await api<{ id: string; aud: string }>(
        resources.access ? appPath + '/' + resources.access : appPath,
        resources.access ? 'PUT' : 'POST',
        { name, type: 'self_hosted', domain: host, session_duration: '1h', app_launcher_visible: false, policies: [policy] },
      )
      if (!access.id || !access.aud) throw new HttpError(424, 'Cloudflare Access did not confirm the application.')
      resources.access = access.id
      await save(resources)
      const aud = access.aud
      if (!resources.created) {
        const domains = await api<{ hostname: string }[]>(root + '/workers/domains?hostname=' + encodeURIComponent(host))
        if (domains.some((d) => d.hostname === host)) throw new HttpError(409, 'This address is already in use.')
        await upload(closed)
        resources.created = true
        await save(resources)
      }
      await routesOff()
      if (!resources.domain) {
        const domain = await api<{ id: string }>(root + '/workers/domains', 'PUT', {
          hostname: host,
          service: name,
          environment: 'production',
          zone_id: zone,
          previews_enabled: false,
        })
        resources.domain = domain.id
        await save(resources)
      }
      const domain = await api<{ hostname: string; service: string }>(root + '/workers/domains/' + resources.domain)
      if (domain.hostname !== host || domain.service !== name) throw new HttpError(409, 'The app address changed.')
      await verifyAccess()
      if (!resources.database) {
        const database = await api<{ uuid: string }>(root + '/d1/database', 'POST', { name })
        resources.database = database.uuid
        await save(resources)
      }
      await query(resources.database, 'CREATE TABLE IF NOT EXISTS state (owner TEXT PRIMARY KEY, value TEXT NOT NULL)')
      await query(
        resources.database,
        'CREATE TABLE IF NOT EXISTS grants (release TEXT PRIMARY KEY, viewers TEXT NOT NULL, expires INTEGER NOT NULL)',
      )
      await query(resources.database, 'DELETE FROM grants WHERE expires <= unixepoch()')
      const settings = JSON.stringify({ ...release, host, issuer, aud })
      try {
        await upload('const SETTINGS = ' + settings + '\n' + gateway, resources.database)
        await routesOff()
        await verifyAccess()
        await renew(resources.database, release.release, release.viewers)
      } catch (error) {
        await upload(closed)
        throw error
      }
    }

    return { deploy, close: () => upload(closed) }
  }
  return { check, worker, renew }
}
