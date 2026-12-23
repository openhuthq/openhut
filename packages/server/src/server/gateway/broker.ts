import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect as netConnect } from 'node:net'
import type { Duplex } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { TLSSocket } from 'node:tls'
import { secretPlaceholder } from '@openhut/common/bots/secret.ts'
import { db } from '../platform/db.ts'
import { errorBody, HttpError, messageOf } from '../platform/http-error.ts'
import type { GatewayBot } from '../bots/bot-service.ts'
import { providers } from '../../plugins/models/providers/index.ts'
import { github } from '../../plugins/github/broker.ts'
import { secretService, type HeldSecret } from '../bots/secret-service.ts'
import { checkedAddress, guardedLookup } from '../platform/network.ts'
import { vaultCa } from './vault-ca.ts'

const IDLE_MS = 120_000
const MAX_SECRET_BODY = 10 << 20
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH'])
const PROXY = /^(cf-|x-forwarded-|x-real-ip$|true-client-ip$|forwarded$|cdn-loop$|via$)/
const STRIPPED = new Set(['authorization', 'x-api-key', 'cookie', 'proxy-authorization', 'chatgpt-account-id', 'x-openai-actor-authorization', 'host', 'connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-connection'])
const UNRELAYED = new Set(['connection', 'keep-alive', 'transfer-encoding', 'set-cookie', 'alt-svc', 'strict-transport-security'])
const GIT_PATH = /^\/([A-Za-z0-9][\w-]*\/[\w.-]+?)(?:\.git)?\/(info\/refs|git-upload-pack|git-receive-pack)$/
const GIT_VERB: Record<string, string> = { 'info/refs': 'refs', 'git-upload-pack': 'fetch from', 'git-receive-pack': 'push to' }
const GIT_PUSH = /\/git-receive-pack$|[?&]service=git-receive-pack(?:&|$)/
const GIT_IDLE_MS = 600_000
const GIT_FETCH_MS = 10_000
const PLACEHOLDER = /openhut-secret-([A-Z][A-Z0-9_]{1,39})/g
const lastQuiet = new Map<string, number>()

export const keyedRoute = { origin: (host: string): string => `https://${host}` }
export const proxyRoute = { target: (host: string, port: number): { host: string; port: number; checkAddress: boolean } => ({ host, port, checkAddress: true }) }

export type Upstream = {
  name: string
  origin: string
  allow: (req: { method: string; path: string }) => boolean
  credential: (bot: GatewayBot, incoming: IncomingHttpHeaders, path: string) => Promise<string>
  apply: (req: { out: Outgoing; secret: string }) => void
  observe?: (headers: Headers) => void
  body?: (json: Record<string, unknown>) => Record<string, unknown>
  rawBody?: (body: Buffer, contentType: string) => Promise<Buffer> | Buffer
  tool?: (path: string) => string | undefined
  idleMs?: number
  lookup?: typeof guardedLookup
}

export type Outgoing = { path: string; headers: Headers }

export const upstreams = new Map<string, Upstream>([
  ...Object.values(providers).map((provider): [string, Upstream] => [provider.upstream.name, provider.upstream]),
  ['github', {
    name: 'github',
    origin: 'https://github.com',
    allow: ({ method, path }) => {
      const match = GIT_PATH.exec(path)
      return !!match && method === (match[2] === 'info/refs' ? 'GET' : 'POST')
    },
    credential: (bot, _incoming, path) => {
      const repo = GIT_PATH.exec(path.split('?')[0])?.[1]
      return github.gitToken({ botId: bot.id, push: GIT_PUSH.test(path), repo })
    },
    apply: ({ out, secret }) => { out.headers.set('authorization', `Basic ${Buffer.from(`x-access-token:${secret}`).toString('base64')}`) },
    tool: (path) => {
      const match = GIT_PATH.exec(path)
      return match ? `github ${GIT_VERB[match[2]]} ${match[1]}` : undefined
    },
    idleMs: GIT_IDLE_MS,
  }],
])

export const brokerService = {
  async forward({ agent: bot, upstream, path, req, res, idleMs = upstream.idleMs ?? IDLE_MS }: Forward): Promise<void> {
    const started = Date.now()
    const method = req.method ?? 'GET'
    const pathname = path.split('?')[0]
    const tool = upstream.tool?.(pathname) ?? `${upstream.name} ${method} ${pathname}`
    if (!upstream.allow({ method, path: pathname })) {
      await audit({ bot, tool, reason: 'Not on the allowed list', outcome: 'denied', started })
      throw new HttpError(403, `The gateway doesn't pass ${tool} through.`)
    }
    const out = { path, headers: forwardable(req.headers) }
    upstream.apply({ out, secret: await upstream.credential(bot, req.headers, path) })
    let body: IncomingMessage | Buffer = req
    if (upstream.body && method === 'POST') {
      body = await rewritten({ req, headers: out.headers, change: upstream.body })
    } else if (upstream.rawBody && BODY_METHODS.has(method)) {
      body = await rewrittenRaw({ req, headers: out.headers, change: upstream.rawBody })
    }
    const status = await relay({ url: new URL(upstream.origin + out.path), method, headers: out.headers, body, res, idleMs, observe: upstream.observe, lookup: upstream.lookup })
      .catch(async (err: unknown) => {
        await audit({ bot, tool, reason: messageOf(err).slice(0, 200), outcome: 'failed', started })
        throw err
      })
    await audit({ bot, tool, reason: `HTTP ${status}`, outcome: status < 400 ? 'allowed' : 'failed', started })
  },

  async withSecrets({ bot, host, path, req, res }: { bot: GatewayBot; host: string; path: string; req: IncomingMessage; res: ServerResponse }): Promise<void> {
    const secrets = await secretService.held({ botId: bot.id })
    const named = new Set([...Object.values(req.headers).flat(), path].flatMap((text) => [...String(text ?? '').matchAll(PLACEHOLDER)].map((match) => match[1])))
    const strays = [...named].filter((name) => !secrets.some((secret) => secret.name === name && secret.hosts.includes(host)))
    const tool = `${host} ${req.method ?? 'GET'} ${path.split('?')[0]}`
    if (strays.length) {
      await audit({ bot, tool, reason: `Refused: ${strays.join(', ')} may not go to ${host}`, outcome: 'denied', started: Date.now() })
      throw new HttpError(403, `The gateway won't send ${strays.join(', ')} to ${host}: ${strays.map((name) => routeOf({ secrets, name })).join(' ')}`)
    }
    const misplaced = [...new Set([
      ...[...path.matchAll(PLACEHOLDER)].map((match) => match[1]),
      ...Object.entries(req.headers).flatMap(([header, value]) => [...String(value ?? '').matchAll(PLACEHOLDER)].map((match) => match[1]).filter((name) => {
        const found = secrets.find((secret) => secret.name === name)
        return !found || found.placement !== 'header' || headerOf(found) !== header
      })),
    ])]
    if (misplaced.length) {
      const hasBody = misplaced.some((name) => secrets.find((secret) => secret.name === name)?.placement === 'body')
      await audit({ bot, tool, reason: `Refused: ${misplaced.join(', ')} outside its slot`, outcome: 'denied', started: Date.now() })
      throw new HttpError(403, hasBody
        ? `The gateway puts ${misplaced.join(', ')} only in the POST body for ${host}, never in the URL or a header.`
        : `The gateway puts ${misplaced.join(', ')} only in the header your owner set for it, never in the URL or another header. Leave the stand-in out: OpenHut adds the key for you.`)
    }
    const sent = secrets.filter((secret) => secret.hosts.includes(host))
    if (!sent.length) throw new HttpError(403, `None of your keys go to ${host}. Call https://${host} directly, or ask for a key with connect and secret.`)
    const headerSecrets = sent.filter((secret) => secret.placement === 'header')
    const bodySecrets = sent.filter((secret) => secret.placement === 'body')
    await brokerService.forward({
      agent: bot, path, req, res,
      upstream: {
        name: host, origin: keyedRoute.origin(host), allow: () => true, credential: async () => '', tool: () => tool, lookup: guardedLookup,
        apply: ({ out }) => {
          for (const secret of headerSecrets) {
            const [header, format] = splitHeader(secret.header)
            out.headers.set(header, format.replaceAll('{value}', secret.value))
          }
        },
        rawBody: bodySecrets.length
          ? async (raw, contentType) => substituteBody({ raw, contentType, bot, host, tool, secrets, bodySecrets })
          : undefined,
      },
    })
    await secretService.used({ ids: sent.map((secret) => secret.id) })
  },

  async mitmConnect({ bot, host, socket, head }: { bot: GatewayBot; host: string; socket: Duplex; head: Buffer }): Promise<void> {
    const { key, cert } = await vaultCa.leafFor(host)
    if (socket.destroyed) return
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head.length) socket.unshift(head)

    const tlsSocket = new TLSSocket(socket, { isServer: true, key, cert })
    const inner = createServer((innerReq, innerRes) => {
      void brokerService.withSecrets({ bot, host, path: innerReq.url ?? '/', req: innerReq, res: innerRes }).catch((err: unknown) => {
        if (innerRes.headersSent) return innerRes.destroy()
        const status = err instanceof HttpError ? err.status : 500
        const body = JSON.stringify(errorBody({ status, message: err instanceof HttpError ? err.message : 'The gateway failed. Try again.' }))
        innerRes.writeHead(status, { 'content-type': 'application/json', connection: 'close' }).end(body)
      })
    })

    await new Promise<void>((resolve) => {
      const done = () => {
        inner.close()
        resolve()
      }
      tlsSocket.once('close', done)
      tlsSocket.on('error', () => tlsSocket.destroy())
      socket.on('error', () => tlsSocket.destroy())
      inner.emit('connection', tlsSocket)
    })
  },

  async tunnelPassthrough({ host, port, socket, head }: { host: string; port: number; socket: Duplex; head: Buffer }): Promise<void> {
    const target = proxyRoute.target(host, port)
    const connectHost = target.checkAddress ? await checkedAddress(target.host) : target.host
    await new Promise<void>((resolve, reject) => {
      let established = false
      const upstream = netConnect({ host: connectHost, port: target.port })
      upstream.setTimeout(IDLE_MS, () => upstream.destroy(new HttpError(504, `The upstream sent nothing for ${IDLE_MS / 1000} seconds.`)))
      upstream.once('connect', () => {
        established = true
        if (socket.destroyed) {
          upstream.destroy()
          return resolve()
        }
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) upstream.write(head)
        upstream.pipe(socket)
        socket.pipe(upstream)
      })
      const finish = () => {
        upstream.destroy()
        socket.destroy()
        resolve()
      }
      upstream.once('close', finish)
      socket.once('close', finish)
      socket.on('error', finish)
      upstream.on('error', (err) => {
        if (!established) {
          upstream.destroy()
          return reject(err instanceof HttpError ? err : new HttpError(502, `The upstream didn't answer (${err.message}).`))
        }
        finish()
      })
    })
  },
}

async function substituteBody({ raw, contentType, bot, host, tool, secrets, bodySecrets }: {
  raw: Buffer
  contentType: string
  bot: GatewayBot
  host: string
  tool: string
  secrets: HeldSecret[]
  bodySecrets: HeldSecret[]
}): Promise<Buffer> {
  const text = raw.toString('utf8')
  const allowedNames = new Set(bodySecrets.map((s) => s.name))
  const found = [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))]
  const forbidden = found.filter((name) => !allowedNames.has(name))
  if (forbidden.length) {
    await audit({ bot, tool, reason: `Refused: ${forbidden.join(', ')} in body to ${host}`, outcome: 'denied', started: Date.now() })
    throw new HttpError(403, `The gateway won't put ${forbidden.join(', ')} in the request body for ${host}: ${forbidden.map((name) => routeOf({ secrets, name })).join(' ')}`)
  }
  if (!found.length) return raw

  const lowerCt = contentType.toLowerCase()
  if (lowerCt.includes('application/x-www-form-urlencoded')) {
    const out = text.split('&').map((part) => {
      const eq = part.indexOf('=')
      if (eq < 0) return part
      const k = part.slice(0, eq)
      const rawVal = part.slice(eq + 1)
      let decoded: string
      try { decoded = decodeURIComponent(rawVal.replaceAll('+', ' ')) } catch { return part }
      let changed = false
      const looksJson = looksLikeJson(decoded)
      let next = decoded
      for (const secret of bodySecrets) {
        const marker = secretPlaceholder(secret.name)
        if (!next.includes(marker)) continue
        const replacement = looksJson ? JSON.stringify(secret.value).slice(1, -1) : secret.value
        next = next.replaceAll(marker, replacement)
        changed = true
      }
      return changed ? `${k}=${encodeURIComponent(next)}` : part
    }).join('&')
    return Buffer.from(out, 'utf8')
  }

  let next = text
  const isJson = lowerCt.includes('application/json')
  for (const secret of bodySecrets) {
    const marker = secretPlaceholder(secret.name)
    if (!next.includes(marker)) continue
    const replacement = isJson ? JSON.stringify(secret.value).slice(1, -1) : secret.value
    next = next.replaceAll(marker, replacement)
  }
  return Buffer.from(next, 'utf8')
}

function looksLikeJson(value: string): boolean {
  const trimmed = value.trim()
  if (!((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']')))) return false
  try { JSON.parse(trimmed); return true } catch { return false }
}

function headerOf(secret: HeldSecret | undefined): string | undefined {
  return secret && splitHeader(secret.header)[0].toLowerCase()
}

function splitHeader(header: string): [string, string] {
  const at = header.indexOf(': ')
  return [header.slice(0, at), header.slice(at + 2)]
}

function routeOf({ secrets, name }: { secrets: HeldSecret[]; name: string }): string {
  const secret = secrets.find((each) => each.name === name)
  return secret ? `${name} only goes to ${secret.hosts.join(', ')}.` : `You have no key named ${name}.`
}

const MAX_REWRITE_BYTES = 16 << 20

async function rewritten({ req, headers, change }: { req: IncomingMessage; headers: Headers; change: (json: Record<string, unknown>) => Record<string, unknown> }): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    size += buf.length
    if (size > MAX_REWRITE_BYTES) throw new HttpError(413, `Requests to the gateway are limited to ${MAX_REWRITE_BYTES >> 20} MB.`)
    chunks.push(buf)
  }
  let json: unknown
  try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new HttpError(400, 'The gateway needs a JSON body here.') }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new HttpError(400, 'The gateway needs a JSON body here.')
  const out = Buffer.from(JSON.stringify(change(json as Record<string, unknown>)))
  headers.set('content-length', String(out.length))
  return out
}

async function rewrittenRaw({ req, headers, change }: { req: IncomingMessage; headers: Headers; change: (body: Buffer, contentType: string) => Promise<Buffer> | Buffer }): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    size += buf.length
    if (size > MAX_SECRET_BODY) throw new HttpError(413, `Requests with Vault body keys are limited to ${MAX_SECRET_BODY >> 20} MB.`)
    chunks.push(buf)
  }
  const out = await change(Buffer.concat(chunks), headers.get('content-type') ?? '')
  headers.delete('transfer-encoding')
  headers.set('content-length', String(out.length))
  return out
}

function relay({ url, method, headers, body, res, idleMs, observe, lookup }: { url: URL; method: string; headers: Headers; body: IncomingMessage | Buffer; res: ServerResponse; idleMs: number; observe?: (headers: Headers) => void; lookup?: typeof guardedLookup }): Promise<number> {
  return new Promise((resolve, reject) => {
    const outgoing = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method, headers: Object.fromEntries(headers), ...(lookup && { lookup }) }, (answer) => {
      const status = answer.statusCode ?? 502
      observe?.(headersOf(answer.headers))
      res.writeHead(status, Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !UNRELAYED.has(name))))
      pipeline(answer, res).then(() => resolve(status), (err: unknown) => reject(err instanceof Error ? err : new Error(messageOf(err))))
    })
    outgoing.setTimeout(idleMs, () => outgoing.destroy(new HttpError(504, `The upstream sent nothing for ${idleMs / 1000} seconds.`)))
    outgoing.on('error', (err) => reject(res.headersSent ? err : new HttpError(err instanceof HttpError ? err.status : 502, err instanceof HttpError ? err.message : `The upstream didn't answer (${err.message}).`)))
    res.on('close', () => { if (!res.writableFinished) outgoing.destroy() })
    if (Buffer.isBuffer(body)) outgoing.end(body)
    else pipeline(body, outgoing).catch(() => outgoing.destroy())
  })
}

function forwardable(incoming: IncomingHttpHeaders): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(incoming)) {
    if (value === undefined || STRIPPED.has(name) || PROXY.test(name)) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  return headers
}

function headersOf(incoming: IncomingHttpHeaders): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(incoming)) if (typeof value === 'string') headers.set(name, value)
  return headers
}

async function audit({ bot, tool, reason, outcome, started }: { bot: GatewayBot; tool: string; reason: string; outcome: 'allowed' | 'denied' | 'failed'; started: number }): Promise<void> {
  if (outcome === 'allowed' && tool.startsWith('github refs ')) return
  const quietMs = quietFor(tool)
  if (outcome === 'allowed' && quietMs) {
    const key = `${bot.id} ${tool}`
    if (started - (lastQuiet.get(key) ?? 0) < quietMs) return
    lastQuiet.set(key, started)
  }
  await db.insertInto('tool_call').values({ agent_id: bot.id, connection_id: null, tool, reason, outcome, ms: Date.now() - started }).execute()
}

function quietFor(tool: string): number {
  if (tool.startsWith('github fetch from ')) return GIT_FETCH_MS
  return 0
}

type Forward = { agent: GatewayBot; upstream: Upstream; path: string; req: IncomingMessage; res: ServerResponse; idleMs?: number }
