import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { orgScope } from '../platform/org-scope.ts'
import { errorBody, HttpError, messageOf } from '../platform/http-error.ts'
import { log } from '../platform/events.ts'
import { botService } from '../bots/bot-service.ts'
import { plugins } from '../../core/plugins.ts'
import { testAnthropic, testModel } from './test-model.ts'
import { brokerService, upstreams } from './broker.ts'
import { activity } from './activity.ts'
import { sleep } from '../bots/sleep.ts'
import { JOB_ID, jobs } from '../../plugins/coders/jobs.ts'
import { serveMcp } from '../../plugins/coders/mcp.ts'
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
    return createServer(LIMITS, gatewayServer.serve)
  },

  serve(req: IncomingMessage, res: ServerResponse): void {
    void inBotsOrg(req, () => handle(req, res)).catch((err: unknown) => fail(res, err))
  },
}

async function inBotsOrg(req: IncomingMessage, run: () => Promise<void>): Promise<void> {
  if (orgScope.single) return run()
  const id = /^(?:Agent|Bearer) (?:sk-ant-oat01-)?([a-z]+_[a-z0-9]+)\./.exec(String(req.headers.authorization ?? ''))?.[1]
  const row = id ? await orgScope.everywhere(() => db.selectFrom('agent').select('org_id').where('id', '=', id).executeTakeFirst()) : undefined
  return row ? orgScope.run(row.org_id, run) : run()
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://gateway')
  if (url.pathname === '/up') return json(res, 200, { ok: true })
  if (url.pathname.startsWith('/test-anthropic/') && config.modelMode === 'test') return testAnthropic({ req, body: await readBody(req), res })
  const token = /^(?:Agent|Bearer) (?:sk-ant-oat01-)?(.+)$/.exec(String(req.headers.authorization ?? ''))?.[1]
  const bot = token ? await botService.byToken({ token }) : undefined
  if (!bot) return json(res, 401, errorBody({ status: 401, message: 'Send this bot\'s own token.' }))
  const path = url.pathname
  if (activity.count(bot.id) >= PER_BOT) return refused({ botId: bot.id, path, res })
  void sleep.touch(bot.id).catch((err: unknown) => log.warn({ event: 'gateway.touch_failed', agent: bot.id, error: messageOf(err) }))
  activity.started(bot.id)
  res.on('close', () => activity.ended(bot.id))
  const pinged = req.method === 'POST' && /^\/coder\/([\w-]{1,60})\/(changed|ended|alive)$/.exec(path)
  if (pinged && pinged[2] === 'alive') return json(res, 202, { ok: true })
  if (pinged && JOB_ID.test(pinged[1]!)) return json(res, 202, { ok: pinged[2] === 'changed' || await jobs.ended({ botId: bot.id, id: pinged[1]! }) })
  if (pinged) return json(res, await runs.ping({ botId: bot.id, threadId: pinged[1]! }) ? 202 : 404, { ok: true })
  const run = /^\/mcp\/(th_\w{1,60})$/.exec(path)?.[1]
  if (run && req.method !== 'POST') return json(res, 405, errorBody({ status: 405, message: 'Send MCP requests with POST.' }))
  if (run) return serveMcp({ bot, threadId: run, req, res, body: await readBody(req) })
  const keyed = /^\/x\/([^/]+)(\/.*)?$/.exec(path)
  if (keyed) return brokerService.withSecrets({ bot, host: keyed[1].toLowerCase(), path: (keyed[2] ?? '/') + url.search, req, res })
  const brokered = /^\/u\/([a-z]+)(\/.*)$/.exec(path)
  const upstream = brokered && upstreams.get(brokered[1])
  if (brokered && upstream) return brokerService.forward({ agent: bot, upstream, path: brokered[2] + url.search, req, res })
  if (path.startsWith('/test-llm/') && config.modelMode === 'test') return testModel({ path, body: await readBody(req), res })
  json(res, 404, errorBody({ status: 404, message: `No route ${path}.` }))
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
  if (status === 500) log.error({ event: 'gateway.error', error: messageOf(err) })
  if (!res.headersSent) json(res, status, errorBody({ status, message: err instanceof HttpError ? err.message : 'The gateway failed. Try again.' }), true)
}

function json(res: ServerResponse, status: number, body: unknown, close = false): void {
  res.writeHead(status, { 'content-type': 'application/json', ...(close && { connection: 'close' }) }).end(JSON.stringify(body))
}

