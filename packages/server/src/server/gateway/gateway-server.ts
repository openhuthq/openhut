import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { orgScope } from '../platform/org-scope.ts'
import { errorBody, HttpError, messageOf } from '../platform/http-error.ts'
import { log } from '../platform/events.ts'
import { botService } from '../bots/bot-service.ts'
import { secretService } from '../bots/secret-service.ts'
import { guardedLookup } from '../platform/network.ts'
import { plugins } from '../../core/plugins.ts'
import { testAnthropic, testModel } from './test-model.ts'
import { brokerService, upstreams } from './broker.ts'
import { activity } from './activity.ts'
import { sleep } from '../bots/sleep.ts'
import { JOB_ID, jobs } from '../../plugins/computer/jobs.ts'
import { serveRun } from '../../plugins/coders/mcp.ts'
import { runs } from '../../plugins/coders/run.ts'

export { toolList } from '../../plugins/connections/index.ts'

const PER_BOT = 8
const MAX_BODY = 1 << 20
const REFUSED_LOG_MS = 60_000
const lastRefused = new Map<string, number>()
const LIMITS = { requestTimeout: 600_000, headersTimeout: 10_000, connectionsCheckingInterval: 2_000 }

export const gatewayServer = {
  start({ port = config.gatewayPort }: { port?: number } = {}): Promise<void> {
    plugins()
    return new Promise((resolve, reject) => {
      gatewayServer.create().once('error', reject).listen(port, '0.0.0.0', () => {
        log.info({ event: 'gateway.listening', port })
        resolve()
      })
    })
  },

  create(): Server {
    const server = createServer(LIMITS, gatewayServer.serve)
    server.on('connect', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      void inBotsOrg(req, () => handleConnect(req, socket, head)).catch((err: unknown) => failConnect(socket, err))
    })
    return server
  },

  serve(req: IncomingMessage, res: ServerResponse): void {
    void inBotsOrg(req, () => handle(req, res)).catch((err: unknown) => fail(res, err))
  },
}

function tokenFromHeaders(headers: IncomingHttpHeaders): string | undefined {
  const auth = /^(?:Agent|Bearer) (?:sk-ant-oat01-)?(.+)$/.exec(String(headers.authorization ?? ''))?.[1]
  if (auth) return auth
  return proxyTokenOf(headers['proxy-authorization'])
}

function proxyTokenOf(header: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(header) ? header[0] : header
  if (!raw) return undefined
  const basic = /^Basic\s+(\S+)$/i.exec(raw.trim())?.[1]
  if (basic) {
    const decoded = Buffer.from(basic, 'base64').toString('utf8')
    const colon = decoded.indexOf(':')
    return (colon >= 0 ? decoded.slice(colon + 1) : decoded) || undefined
  }
  return /^(?:Agent|Bearer)\s+(?:sk-ant-oat01-)?(.+)$/i.exec(raw.trim())?.[1]
}

async function inBotsOrg(req: IncomingMessage, run: () => Promise<void>): Promise<void> {
  if (orgScope.single) return run()
  const token = tokenFromHeaders(req.headers)
  const id = token ? /^([a-z]+_[a-z0-9]+)\./.exec(token)?.[1] : undefined
  const row = id ? await orgScope.everywhere(() => db.selectFrom('agent').select('org_id').where('id', '=', id).executeTakeFirst()) : undefined
  return row ? orgScope.run(row.org_id, run) : run()
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const rawUrl = req.url ?? '/'
  const isHttpProxy = /^https?:\/\//i.test(rawUrl)
  const url = isHttpProxy ? new URL(rawUrl) : new URL(rawUrl, 'http://gateway')
  if (!isHttpProxy && url.pathname === '/up') return json(res, 200, { ok: true })
  if (!isHttpProxy && url.pathname.startsWith('/test-anthropic/') && config.modelMode === 'test') return testAnthropic({ req, body: await readBody(req, 32 << 20), res })
  const token = isHttpProxy ? tokenFromHeaders(req.headers) : /^(?:Agent|Bearer) (?:sk-ant-oat01-)?(.+)$/.exec(String(req.headers.authorization ?? ''))?.[1]
  const bot = token ? await botService.byToken({ token }) : undefined
  if (!bot) return json(res, isHttpProxy ? 407 : 401, errorBody({ status: isHttpProxy ? 407 : 401, message: 'Send this bot\'s own token.' }))
  const path = url.pathname
  if (activity.count(bot.id) >= PER_BOT) return refused({ botId: bot.id, path, res })
  void sleep.touch(bot.id).catch((err: unknown) => log.warn({ event: 'gateway.touch_failed', agent: bot.id, error: messageOf(err) }))
  activity.started(bot.id)
  res.on('close', () => activity.ended(bot.id))
  if (isHttpProxy) {
    const host = url.hostname.toLowerCase()
    const targetPath = url.pathname + url.search
    const secrets = (await secretService.held({ botId: bot.id })).filter((s) => s.hosts.includes(host))
    if (secrets.length) return brokerService.withSecrets({ bot, host, path: targetPath, req, res })
    return brokerService.forward({
      agent: bot,
      path: targetPath,
      req,
      res,
      upstream: { name: host, origin: url.origin, allow: () => true, credential: async () => '', apply: () => undefined, lookup: guardedLookup },
    })
  }
  const pinged = req.method === 'POST' && /^\/coder\/([\w-]{1,60})\/(changed|ended|alive)$/.exec(path)
  if (pinged && pinged[2] === 'alive') return json(res, 202, { ok: true })
  if (pinged && JOB_ID.test(pinged[1]!)) return json(res, 202, { ok: pinged[2] === 'changed' || await jobs.ended({ botId: bot.id, id: pinged[1]! }) })
  if (pinged) return json(res, await runs.ping({ botId: bot.id, threadId: pinged[1]! }) ? 202 : 404, { ok: true })
  const run = /^\/mcp\/(th_\w{1,60})$/.exec(path)?.[1]
  if (run && req.method !== 'POST') return json(res, 405, errorBody({ status: 405, message: 'Send MCP requests with POST.' }))
  if (run) {
    const answer = await serveRun({ bot, threadId: run, headers: new Headers(req.headers as Record<string, string>), body: await readBody(req) })
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text())
    return
  }
  const keyed = /^\/x\/([^/]+)(\/.*)?$/.exec(path)
  if (keyed) return brokerService.withSecrets({ bot, host: keyed[1].toLowerCase(), path: (keyed[2] ?? '/') + url.search, req, res })
  const brokered = /^\/u\/([a-z]+)(\/.*)$/.exec(path)
  const upstream = brokered && upstreams.get(brokered[1])
  if (brokered && upstream) return brokerService.forward({ agent: bot, upstream, path: brokered[2] + url.search, req, res })
  if (path.startsWith('/test-llm/') && config.modelMode === 'test') return testModel({ path, body: await readBody(req, 32 << 20), res })
  json(res, 404, errorBody({ status: 404, message: `No route ${path}.` }))
}

async function handleConnect(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
  const token = proxyTokenOf(req.headers['proxy-authorization'])
  const bot = token ? await botService.byToken({ token }) : undefined
  if (!bot) {
    socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="OpenHut"\r\n\r\n')
    return
  }
  const target = parseAuthority(req.url ?? '')
  if (!target) {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
    return
  }
  if (activity.count(bot.id) >= PER_BOT) {
    socket.end('HTTP/1.1 429 Too Many Requests\r\n\r\n')
    return
  }
  void sleep.touch(bot.id).catch((err: unknown) => log.warn({ event: 'gateway.touch_failed', agent: bot.id, error: messageOf(err) }))
  activity.started(bot.id)
  try {
    const secrets = (await secretService.held({ botId: bot.id })).filter((s) => s.hosts.includes(target.host))
    if (secrets.length) {
      await brokerService.mitmConnect({ bot, host: target.host, socket, head })
    } else {
      await brokerService.tunnelPassthrough({ host: target.host, port: target.port, socket, head })
    }
  } finally {
    activity.ended(bot.id)
  }
}

function parseAuthority(raw: string): { host: string; port: number } | undefined {
  const ipv6 = /^\[([^\]]+)\]:(\d{1,5})$/.exec(raw)
  if (ipv6) {
    const port = Number(ipv6[2])
    return port >= 1 && port <= 65535 ? { host: ipv6[1].toLowerCase(), port } : undefined
  }
  const at = raw.lastIndexOf(':')
  if (at <= 0) return undefined
  const host = raw.slice(0, at).toLowerCase()
  const port = Number(raw.slice(at + 1))
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return undefined
  return { host, port }
}

function failConnect(socket: Duplex, err: unknown): void {
  if (socket.destroyed) return
  const status = err instanceof HttpError ? err.status : 502
  if (status >= 500) log.error({ event: 'gateway.connect_error', error: messageOf(err) })
  socket.end(`HTTP/1.1 ${status} Proxy Error\r\n\r\n`)
}

function refused({ botId, path, res }: { botId: string; path: string; res: ServerResponse }): void {
  if (Date.now() - (lastRefused.get(botId) ?? 0) >= REFUSED_LOG_MS) {
    lastRefused.set(botId, Date.now())
    log.warn({ event: 'gateway.too_many', agentId: botId, path, open: activity.count(botId) })
  }
  json(res, 429, errorBody({ status: 429, message: `This bot already has ${PER_BOT} requests running. Wait for them.` }), true)
}

async function readBody(req: IncomingMessage, limit = MAX_BODY): Promise<unknown> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, `Requests to the gateway are limited to ${limit >> 20} MB.`)
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return undefined
  try { return JSON.parse(raw) } catch { throw new HttpError(400, 'The request body isn\'t valid JSON.') }
}

function fail(res: ServerResponse, err: unknown): void {
  const status = err instanceof HttpError ? err.status : 500
  if (status >= 500) log.error({ event: 'gateway.error', error: messageOf(err) })
  if (!res.headersSent) json(res, status, errorBody({ status, message: err instanceof HttpError ? err.message : 'The gateway failed. Try again.' }), true)
}

function json(res: ServerResponse, status: number, body: unknown, close = false): void {
  res.writeHead(status, { 'content-type': 'application/json', ...(close && { connection: 'close' }) }).end(JSON.stringify(body))
}
