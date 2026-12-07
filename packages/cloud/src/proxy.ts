import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http'
import https from 'node:https'
import { extname, join, normalize, sep } from 'node:path'
import type { Duplex } from 'node:stream'
import { sql } from 'kysely'
import { personOf, withoutCookie } from './auth.ts'
import { config, COOKIE, rules } from './config.ts'
import { db } from './db.ts'
import { deps } from './deps.ts'
import { PROXY_HEADER, RECEIVED_HEADER, targetOf, type Target } from './install.ts'
import { ledger } from './ledger.ts'
import { machineOf, machines } from './machines.ts'
import { orgs } from './orgs.ts'
import { machinePage, type MachineKind } from './pages/machine.ts'
import { hmac, sha256 } from './secrets.ts'

const HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'host', 'content-length', 'forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-for', 'x-forwarded-prefix', 'x-real-ip', PROXY_HEADER, RECEIVED_HEADER]
const MAX_BODY = 1 << 20
const MAX_ATTEMPTS = 10
const WAKING_HEADER = 'x-openhut-waking'
const EGGHEAD = { id: 'ag_eggchief', name: 'Chief of Staff', profile: 'egghead' }
export const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' }
type Org = NonNullable<Awaited<ReturnType<typeof orgs.bySlug>>>

export function isWebhook({ method, path, allowlist = config.webhookPaths }: { method: string; path: string; allowlist?: string[] }): boolean {
  const bare = path.split('?')[0]!
  return allowlist.some((entry) => {
    const [verb, prefix] = entry.split(' ')
    if (verb !== method || !prefix) return false
    return prefix.endsWith('/') ? bare.startsWith(prefix) && bare.length > prefix.length : bare === prefix
  })
}

export function wakeReason({ method, path, member }: { method: string; path: string; member: boolean }): 'webhook' | 'member' | null {
  if (isWebhook({ method, path })) return 'webhook'
  return member ? 'member' : null
}

export function slackChallenge({ method, path, body }: { method: string; path: string; body: Buffer }): string | null {
  if (!isWebhook({ method, path, allowlist: config.slackPaths })) return null
  try {
    const json = JSON.parse(body.toString('utf8')) as { type?: string; challenge?: string }
    return json.type === 'url_verification' && typeof json.challenge === 'string' ? json.challenge : null
  } catch {
    return null
  }
}

// Matches the install's relayedAt (packages/runtime/src/server/channels/inbound.ts): unix seconds, HMAC over "<t>:<x-slack-signature>",
// keyed by the install's OPENHUT_PROXY_SECRET, which is sha256 of the machine secret.
export function signReceived({ secret, at, slackSignature }: { secret: string; at: Date; slackSignature: string }): string {
  const t = Math.floor(at.getTime() / 1000)
  return `t=${t},v1=${hmac({ secret: sha256(secret), data: `${t}:${slackSignature}` })}`
}

function forwarded(slug: string): Record<string, string> {
  const cloud = new URL(config.url)
  return { 'x-forwarded-host': cloud.host, 'x-forwarded-proto': cloud.protocol.slice(0, -1), 'x-forwarded-prefix': `/${slug}` }
}

export function scopeCookie({ cookie, slug }: { cookie: string; slug: string }): string | null {
  const [pair = '', ...attributes] = cookie.split(';').map((part) => part.trim())
  if (pair.split('=')[0]!.trim() === COOKIE) return null
  const kept = attributes.filter((attribute) => !/^(domain|path)\s*=/i.test(attribute) && attribute)
  const path = attributes.find((attribute) => /^path\s*=/i.test(attribute))?.replace(/^path\s*=\s*/i, '') ?? ''
  const scoped = path === `/${slug}` || path.startsWith(`/${slug}/`) ? path : `/${slug}/`
  return [pair, `Path=${scoped}`, ...kept].join('; ')
}

function scopedHeaders({ headers, slug }: { headers: IncomingHttpHeaders; slug: string }): IncomingHttpHeaders {
  const cookies = headers['set-cookie']
  if (!cookies) return headers
  return { ...headers, 'set-cookie': cookies.map((cookie) => scopeCookie({ cookie, slug })).filter((cookie): cookie is string => cookie !== null) }
}

function cleanHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (HOP.includes(name) || value === undefined) continue
    out[name] = Array.isArray(value) ? value.join(', ') : value
  }
  const cookie = withoutCookie({ header: out.cookie, name: COOKIE })
  if (cookie) out.cookie = cookie
  else delete out.cookie
  return out
}

export const queue = {
  async add({ org, method, path, headers, body }: { org: string; method: string; path: string; headers: Record<string, string>; body: Buffer }): Promise<void> {
    const { cookie: _cookie, ...kept } = headers
    await db.insertInto('webhook').values({ org_id: org, method, path, headers: JSON.stringify(kept), body, error: null, delivered_at: null, dead_at: null, received_at: deps.now(), next_at: deps.now() }).execute()
  },

  async deliver(org: string): Promise<number> {
    const target = await targetOf(org)
    const machine = await machineOf(org)
    if (!target || machine?.state !== 'awake') return 0
    const due = await db.selectFrom('webhook').selectAll().where('org_id', '=', org).where('delivered_at', 'is', null).where('dead_at', 'is', null)
      .where('next_at', '<=', deps.now()).orderBy('id').limit(100).execute()
    let sent = 0
    for (const hook of due) {
      const status = await fetch(`${target.url}${hook.path}`, {
        method: hook.method, body: Buffer.from(hook.body), signal: AbortSignal.timeout(30_000),
        headers: { ...hook.headers, ...forwarded(machine.slug), [PROXY_HEADER]: target.secret, [RECEIVED_HEADER]: signReceived({ secret: target.secret, at: hook.received_at, slackSignature: hook.headers['x-slack-signature'] ?? '' }) },
      }).then((reply) => reply.status, () => 0)
      const attempts = hook.attempts + 1
      if (status >= 200 && status < 300) {
        await db.updateTable('webhook').set({ delivered_at: deps.now(), attempts }).where('id', '=', hook.id).execute()
        sent++
        continue
      }
      const final = (status >= 400 && status < 500 && status !== 408 && status !== 429) || attempts >= MAX_ATTEMPTS
      const wait = Math.min(2 ** attempts * 15_000, 3_600_000)
      await db.updateTable('webhook').set({
        attempts, error: status ? `The install answered ${status}.` : 'The install didn’t answer.',
        next_at: new Date(deps.now().getTime() + wait), dead_at: final ? deps.now() : null,
      }).where('id', '=', hook.id).execute()
      if (final) await deps.alert(`A webhook for ${org} went to the dead-letter list after ${attempts} tries (${hook.method} ${hook.path}, ${status || 'no answer'}).`)
      if (!final) break
    }
    return sent
  },

  async deliverAll(): Promise<void> {
    const orgsWithWork = await db.selectFrom('webhook').select('org_id').distinct().where('delivered_at', 'is', null).where('dead_at', 'is', null).execute()
    for (const { org_id } of orgsWithWork) await queue.deliver(org_id).catch((error: unknown) => console.error('webhook delivery failed', org_id, error))
  },

  async deadLetters(org?: string) {
    let query = db.selectFrom('webhook').select(['id', 'org_id', 'method', 'path', 'received_at', 'attempts', 'error', 'dead_at']).where('dead_at', 'is not', null)
    if (org) query = query.where('org_id', '=', org)
    return query.orderBy('id', 'desc').limit(200).execute()
  },

  async pending(org: string): Promise<number> {
    const row = await db.selectFrom('webhook').select(sql<string>`count(*)`.as('n')).where('org_id', '=', org).where('delivered_at', 'is', null).where('dead_at', 'is', null).executeTakeFirstOrThrow()
    return Number(row.n)
  },
}

function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((done) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) { done(null); req.destroy() } else parts.push(chunk)
    })
    req.on('end', () => done(Buffer.concat(parts)))
    req.on('error', () => done(null))
  })
}

function upstream({ req, target, slug, path }: { req: IncomingMessage; target: Target; slug: string; path: string }) {
  const url = new URL(target.url)
  const headers: Record<string, string> = {
    ...cleanHeaders(req.headers), host: url.host, ...forwarded(slug),
    'x-forwarded-for': req.socket.remoteAddress ?? '', [PROXY_HEADER]: target.secret,
  }
  if (req.headers.upgrade) Object.assign(headers, { connection: 'Upgrade', upgrade: req.headers.upgrade })
  const options = { hostname: url.hostname, port: url.port || undefined, path, method: req.method, headers, servername: url.hostname }
  return url.protocol === 'https:' ? https.request(options) : http.request(options)
}

function send({ res, status, html, json, retry, headers = {} }: { res: ServerResponse; status: number; html?: string; json?: unknown; retry?: string; headers?: Record<string, string> }): void {
  const all: Record<string, string> = { 'cache-control': 'no-store', 'content-type': html ? 'text/html; charset=utf-8' : 'application/json', ...headers }
  if (retry) all['retry-after'] = retry
  res.writeHead(status, all).end(html ?? JSON.stringify(json))
}

function machineKind({ reason, failed }: { reason: string | null; failed: boolean }): MachineKind | 'waking' {
  if (!reason) return 'asleep'
  return failed ? 'failed' : 'waking'
}

export function underBase({ html, base }: { html: string; base: string }): string {
  const moved = html.replace(/(\s(?:src|href)=["'])\/(?!\/)/g, `$1${base}/`)
  return /<base\s/i.test(moved) ? moved : moved.replace(/<head([^>]*)>/i, `<head$1><base href="${base}/">`)
}

export function appFile(path: string): string | null {
  const bare = path.split('?')[0]!
  let decoded: string
  try {
    decoded = decodeURIComponent(bare)
  } catch {
    return null
  }
  const file = join(config.appDir, normalize(`/${decoded}`))
  return file.startsWith(config.appDir + sep) && existsSync(file) && statSync(file).isFile() ? file : null
}

function serveFile({ res, file, slug }: { res: ServerResponse; file: string; slug: string }): void {
  const page = extname(file) === '.html'
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': page ? 'no-cache' : 'public, max-age=31536000, immutable' })
  if (page) res.end(underBase({ html: readFileSync(file, 'utf8'), base: `/${slug}` }))
  else createReadStream(file).pipe(res)
}

async function awakeWithin(org: string): Promise<Target | null> {
  const until = Date.now() + rules.holdMs
  for (;;) {
    const machine = await machineOf(org)
    if (machine?.state === 'awake') return targetOf(org)
    if (machine?.state !== 'waking' || machine.wake_error || Date.now() >= until) return null
    await new Promise((done) => setTimeout(done, 250))
  }
}

function forward({ req, res, target, slug, path }: { req: IncomingMessage; res: ServerResponse; target: Target; slug: string; path: string }): void {
  const out = upstream({ req, target, slug, path })
  out.on('response', (answer) => { res.writeHead(answer.statusCode ?? 502, scopedHeaders({ headers: answer.headers, slug })); answer.pipe(res) })
  out.on('error', () => res.headersSent ? res.destroy() : send({ res, status: 502, retry: '5', json: { error: { type: 'api_error', message: 'Your computer didn’t answer. Try again.' } } }))
  req.pipe(out)
}

const wantsPage = (req: IncomingMessage) => req.method === 'GET' && (req.headers.accept ?? '').includes('text/html')

export async function proxyRequest({ req, res, org, rest: path }: { req: IncomingMessage; res: ServerResponse; org: Org; rest: string }): Promise<void> {
  const method = req.method ?? 'GET'
  const asset = method === 'GET' && path.startsWith('/assets/') ? appFile(path) : null
  if (asset) return serveFile({ res, file: asset, slug: org.slug })
  if (isWebhook({ method, path })) {
    const body = await readBody(req)
    if (!body) return send({ res, status: 413, json: { error: { type: 'invalid_request_error', message: 'The request is too large.' } } })
    const challenge = slackChallenge({ method, path, body })
    if (challenge) return send({ res, status: 200, json: { challenge } })
    await queue.add({ org: org.id, method, path, headers: cleanHeaders(req.headers), body })
    send({ res, status: 202, json: { object: 'webhook', queued: true } })
    const state = await machines.wake({ org: org.id, reason: 'webhook' })
    if (state === 'awake') await queue.deliver(org.id)
    return
  }
  const machine = await machineOf(org.id)
  const target = await targetOf(org.id)
  if (machine?.state === 'awake' && target) return forward({ req, res, target, slug: org.slug, path })
  const person = await personOf(req.headers.cookie)
  const member = person ? await orgs.isMember({ org: org.id, email: person.email }) : false
  const reason = wakeReason({ method, path, member })
  const balance = await ledger.balance(org.owner_id)
  const page = { name: org.name, slug: org.slug, owner: person?.id === org.owner_id, balance }
  if (org.disabled || balance <= 0) {
    return wantsPage(req) ? send({ res, status: 402, html: machinePage({ kind: 'credits', ...page }) }) : send({ res, status: 402, json: { error: { type: 'invalid_request_error', message: 'Out of credits.' } } })
  }
  const failed = Boolean(machine?.wake_error) && reason === 'member'
  const state = reason && !failed ? await machines.wake({ org: org.id, reason }) : machine?.state ?? 'asleep'
  const awake = state === 'awake' ? await targetOf(org.id) : null
  if (awake) return forward({ req, res, target: awake, slug: org.slug, path })
  const kind = machineKind({ reason, failed: failed || Boolean((await machineOf(org.id))?.wake_error) })
  if (kind === 'waking' && method === 'GET' && !path.startsWith('/api/')) {
    const file = appFile(path) ?? (wantsPage(req) ? appFile('/index.html') : null)
    if (file) return serveFile({ res, file, slug: org.slug })
  }
  if (wantsPage(req)) return send({ res, status: 503, retry: '5', html: machinePage({ kind: kind === 'waking' ? 'asleep' : kind, ...page }) })
  if (kind === 'asleep') return send({ res, status: 503, retry: '5', json: { error: { type: 'api_error', message: 'Its computer is asleep. Sign in to wake it.' } } })
  const message = kind === 'failed' ? 'Your computer didn’t start. Reload the page to try again.' : 'Waking up.'
  send({ res, status: 503, retry: '2', headers: { [WAKING_HEADER]: kind }, json: { error: { type: 'api_error', message }, waking: { state: kind, agents: [EGGHEAD] } } })
}

async function upgradeTarget({ org, asleep, member }: { org: string; asleep: boolean; member: boolean }): Promise<Target | null> {
  if (!asleep) return targetOf(org)
  if (!member) return null
  return awakeWithin(org)
}

export async function proxyUpgrade({ req, socket, head, org, rest }: { req: IncomingMessage; socket: Duplex; head: Buffer; org: Org; rest: string }): Promise<void> {
  const machine = await machineOf(org.id)
  const asleep = machine?.state !== 'awake'
  const person = asleep ? await personOf(req.headers.cookie) : null
  const member = person ? await orgs.isMember({ org: org.id, email: person.email }) : false
  if (member && !machine?.wake_error) await machines.wake({ org: org.id, reason: 'member' })
  const target = await upgradeTarget({ org: org.id, asleep, member })
  if (!target) {
    socket.end('HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    return
  }
  const out = upstream({ req, target, slug: org.slug, path: rest })
  out.on('upgrade', (answer, upSocket, upHead) => {
    const lines = [`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}`]
    for (let i = 0; i < answer.rawHeaders.length; i += 2) {
      const value = answer.rawHeaders[i]!.toLowerCase() === 'set-cookie' ? scopeCookie({ cookie: answer.rawHeaders[i + 1]!, slug: org.slug }) : answer.rawHeaders[i + 1]
      if (value !== null) lines.push(`${answer.rawHeaders[i]}: ${value}`)
    }
    socket.write(`${lines.join('\r\n')}\r\n\r\n`)
    if (upHead.length) socket.write(upHead)
    if (head.length) upSocket.write(head)
    upSocket.pipe(socket).pipe(upSocket)
    upSocket.on('error', () => socket.destroy())
    socket.on('error', () => upSocket.destroy())
  })
  out.on('response', (answer) => { socket.end(`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`) })
  out.on('error', () => socket.destroy())
  out.end()
}
