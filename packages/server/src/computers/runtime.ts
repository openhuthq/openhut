import { connect } from 'node:net'
import { duplexPair, type Duplex } from 'node:stream'
import * as z from 'zod/mini'
import { db } from '../server/platform/db.ts'
import { log } from '../server/platform/events.ts'
import { HttpError, messageOf } from '../server/platform/http-error.ts'
import { config } from '../server/platform/config.ts'
import { botApiUrl, botSubnet } from '../server/platform/network.ts'
import { orgScope } from '../server/platform/org-scope.ts'
import { computers } from './computers.ts'
import { link } from './link.ts'

// On Boat, even reading a file can resume a sleeping computer.
const COMPUTE_COMMANDS = new Set(['resume', 'exec', 'skills', 'read', 'write', 'delete', 'stat'])
const TIMEOUT_MS = 180_000
// Longer than agentd's own limit for a launch, so a slow wake ends with agentd's answer.
const WAKE_MS = 21 * 60_000
const STATES_MS = 3_000
const MAX_LIVE_LINE = 64 << 10
const PIECE = 512 << 10
const Features = z.object({ browser: z.boolean() })
const Failure = z.object({ ok: z.literal(false), error: z.string(), diskTooSmall: z.optional(z.boolean()), noStartsLeft: z.optional(z.boolean()) })
const Change = z.enum(['created', 'started', 'restarted', 'stopped', 'paused', 'pending', 'none'])
const local = config.agentdInProcess ? await import('@openhut/runtime/serve.ts') : undefined
await local?.boot()

export const agentd = {
  health: () => ask({ request: { cmd: 'health' }, doing: 'check its health', schema: z.object({ firewall: z.boolean(), imageReady: z.optional(z.boolean()), gvisor: z.optional(z.boolean()), features: z.optional(Features) }) }),
  ps: ({ on }: { on?: Own } = {}) => ask({ on, request: { cmd: 'ps' }, doing: 'list the bots', schema: z.object({ states: z.record(z.string(), z.string()) }) }),
  cost: ({ id }: { id: string }) => ask({ request: { cmd: 'cost', id }, doing: 'read the bot\'s compute cost', schema: z.object({ usd: z.number(), seconds: z.optional(z.number()), box: z.optional(z.string()) }) }),
  address: ({ id }: { id: string }) => ask({ request: { cmd: 'address', id }, doing: 'find the bot', schema: z.object({ url: z.nullable(z.string()) }) }),
  expose: ({ id, port }: { id: string; port: number }) => ask({ request: { cmd: 'expose', id, port }, doing: 'open the live preview', schema: z.object({ url: z.nullable(z.string()) }) }),
  apply: ({ id, net, files, browser, running, force = false, restart = true }: { id: string; net: number; files: BotFiles; browser: boolean; running: boolean; force?: boolean; restart?: boolean }) =>
    ask({ request: { cmd: 'apply', id, net, files, browser, running, force, restart }, doing: 'set up the bot', schema: z.object({ applied: z.string(), change: Change }) }),
  stop: ({ id, on }: { id: string; on?: Own }) => ask({ on, request: { cmd: 'stop', id }, doing: 'stop the bot', schema: z.object({ stopped: z.string() }) }),
  pause: ({ id }: { id: string }) => ask({ request: { cmd: 'pause', id }, doing: 'put the bot to sleep', schema: z.object({ paused: z.boolean() }) }),
  resume: ({ id }: { id: string }) => ask({ request: { cmd: 'resume', id }, timeoutMs: WAKE_MS, doing: 'wake the bot', schema: z.object({ resumed: z.boolean() }) }),
  remove: ({ id, trash = false, on }: { id: string; trash?: boolean; on?: Own }) => ask({ on, request: { cmd: 'rm', id, trash }, doing: 'delete the bot', schema: z.object({ removed: z.string() }) }),
  skills: ({ id }: { id: string }) => ask({ request: { cmd: 'skills', id }, doing: 'list the skills', schema: z.object({ skills: z.array(z.object({ path: z.string(), head: z.string() })), bundled: z.string() }) }),
  read: async ({ id, path }: { id: string; path: string }): Promise<Buffer | null> => {
    const { body } = await ask({ request: { cmd: 'read', id, path }, doing: 'read the file', schema: z.object({ body: z.nullable(z.string()) }) })
    return body === null ? null : Buffer.from(body, 'base64')
  },
  write: ({ id, path, body, create }: { id: string; path: string; body: Buffer | string; create?: boolean }) =>
    ask({ request: { cmd: 'write', id, path, create }, body: Buffer.from(body).toString('base64'), doing: 'save the file in the bot\'s home', schema: z.object({ path: z.string() }) }),
  delete: ({ id, paths }: { id: string; paths: string[] }) => ask({ request: { cmd: 'delete', id, paths }, doing: 'delete the files', schema: z.object({ removed: z.array(z.string()) }) }),
  stat: ({ id, paths }: { id: string; paths: string[] }) => ask({ request: { cmd: 'stat', id, paths }, doing: 'look for the files', schema: z.object({ files: z.array(z.object({ path: z.string(), size: z.number() })) }) }),
  computerPause: ({ id, on }: { id: string; on: boolean }) => ask({ request: { cmd: 'computer-pause', id, on }, doing: 'pause the bot\'s browser', schema: z.object({ paused: z.boolean() }) }),
  exec: ({ id, command, timeoutMs }: { id: string; command: string; timeoutMs?: number }) => ask({ request: { cmd: 'exec', id, command, timeoutMs }, doing: 'run the command', schema: z.object({ output: z.string(), code: z.number(), timedOut: z.boolean() }) }),
}

const boxes = new Map<string, string>()

export async function botFetch({ bot, path, init }: { bot: { id: string; net: number }; path: string; init: RequestInit }): Promise<Response> {
  return fetch(`${await baseOf(bot)}${path}`, init).catch((err: unknown) => {
    boxes.delete(bot.id)
    throw err
  })
}

async function baseOf(bot: { id: string; net: number }): Promise<string> {
  if (!config.cloud) return botApiUrl(bot.net)
  const known = boxes.get(bot.id)
  if (known) return known
  const { url } = await agentd.address({ id: bot.id })
  if (!url) throw new HttpError(503, 'This bot is still starting.')
  boxes.set(bot.id, url)
  return url
}

export function computerEvents({ id, onLine, onEnd }: { id: string; onLine: (line: string) => void; onEnd: () => void }): Stream {
  return stream({ id, request: { cmd: 'computer-events', id }, onLine, onEnd })
}

export type Hop = { key: string; https: boolean; host: string; port?: number; hostHeader: string; cookie?: string; query?: string }
const exposed = new Map<string, URL>()

export async function portOf({ botId, net, port }: { botId: string; net: number; port: number }): Promise<Hop> {
  const own = await computers.of(botId)
  if (own) throw new HttpError(409, `Live previews don’t work on ${own.name} yet. Open the published version instead.`)
  const key = `${botId}:${port}`
  if (config.cloud && !exposed.has(key)) {
    const { url } = await agentd.expose({ id: botId, port })
    if (url) exposed.set(key, new URL(url))
  }
  const boat = exposed.get(key)
  if (!boat) return { key, https: false, host: config.fakeAgents ? '127.0.0.1' : `${botSubnet(net)}.2`, port, hostHeader: `localhost:${port}` }
  const token = boat.searchParams.get('_token')
  return { key, https: true, host: boat.hostname, hostHeader: boat.host, ...token && { cookie: `_port_auth=${token}`, query: `_token=${token}` } }
}

export function forgetPort(hop: Hop): void {
  exposed.delete(hop.key)
}

function stream({ id, request, onLine, onEnd }: { id: string; request: Record<string, unknown>; onLine: (line: string) => void; onEnd: () => void }): Stream {
  let socket: Duplex | undefined
  let closed = false
  let pending = ''
  void Promise.resolve().then(() => {
    socket = connectAgentd()
    if (closed) return socket.destroy()
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      pending += chunk
      for (let end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n')) {
        onLine(pending.slice(0, end))
        pending = pending.slice(end + 1)
      }
      if (pending.length > MAX_LIVE_LINE) socket?.destroy()
    })
    socket.on('end', () => {
      if (pending) onLine(pending)
      pending = ''
      socket?.destroy()
    })
    socket.on('error', () => socket?.destroy())
    socket.on('close', onEnd)
    socket.write(`${JSON.stringify(request)}\n`)
  }).catch(() => onEnd())
  return { send: (line) => socket?.write(`${line}\n`), close: () => { closed = true; socket?.destroy() } }
}

export async function features(): Promise<z.output<typeof Features>> {
  return (await agentd.health().catch(() => undefined))?.features ?? { browser: false }
}

let states: { at: number; found: Promise<Record<string, string> | undefined> } | undefined

export function containerStates(): Promise<Record<string, string> | undefined> {
  if (states && Date.now() - states.at < STATES_MS) return states.found
  const found = Promise.all([agentd.ps(), away()]).then(([reply, own]) => ({ ...reply.states, ...Object.fromEntries(own.map(({ id, computer_id }) => [id, link.up(computer_id!) ? 'running' : 'exited'])) }), () => undefined)
  states = { at: Date.now(), found }
  return found
}

export function forgetStates(): void {
  states = undefined
}

async function ask<S extends z.ZodMiniType>({ on, request, body, doing, schema, timeoutMs }: { on?: Own; request: Record<string, unknown>; body?: string; doing: string; schema: S; timeoutMs?: number }): Promise<z.output<S>> {
  const own = on ?? (request.id && request.cmd !== 'cost' ? await computers.of(String(request.id)) : undefined)
  if (config.cloud && !own && COMPUTE_COMMANDS.has(String(request.cmd))) {
    const { requireComputer } = await import('../server/team/compute-access.ts')
    await requireComputer()
  }
  const everywhere = request.cmd === 'rm' && !on
  if (own && everywhere) await send({ own, request, doing }).catch((err: unknown) => log.warn({ event: 'computer.box_left', agent: String(request.id), error: messageOf(err) }))
  const reply = await send({ own: everywhere ? undefined : own, request, body, doing, timeoutMs })
  const failure = z.safeParse(Failure, reply)
  if (failure.success && failure.data.diskTooSmall) throw new HttpError(409, 'The saved files no longer fit on this Cloud computer. Contact support to free up space.')
  if (failure.success && failure.data.noStartsLeft) throw new HttpError(429, 'Computers are busy right now. Try again later.')
  if (failure.success) throw new HttpError(502, own ? `${own.name} couldn’t ${doing}: ${failure.data.error}` : `OpenHut couldn't ${doing}: ${failure.data.error}. Restart OpenHut and try again.`)
  const parsed = z.safeParse(schema, reply)
  if (!parsed.success) throw new HttpError(502, `OpenHut couldn't ${doing}. Update OpenHut and try again.`)
  return parsed.data
}

function away(): Promise<{ id: string; computer_id: string | null }[]> {
  return orgScope.everywhere(() => db.selectFrom('agent').select(['id', 'computer_id']).where('computer_id', 'is not', null).execute())
}

function send({ own, request, body, doing, timeoutMs = TIMEOUT_MS }: { own?: Own; request: Record<string, unknown>; body?: string; doing: string; timeoutMs?: number }): Promise<unknown> {
  const gone = () => new HttpError(503, own ? `${own.name} stopped answering. Try again in a minute.` : 'Bots can\'t run right now. Restart OpenHut.')
  return new Promise((resolve, reject) => {
    const socket = own ? computers.open(own) : connectAgentd()
    let buffer = ''
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new HttpError(504, `OpenHut didn't ${doing} in time. Try again.`))
    }, timeoutMs)
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => { buffer += chunk })
    socket.on('end', () => {
      clearTimeout(timer)
      socket.destroy()
      try { resolve(JSON.parse(buffer)) } catch { reject(own ? gone() : new HttpError(502, `OpenHut couldn't ${doing}. Try again.`)) }
    })
    socket.on('error', (err) => {
      clearTimeout(timer)
      log.error({ event: 'agentd.unreachable', error: err.message })
      reject(gone())
    })
    socket.on('close', () => {
      clearTimeout(timer)
      reject(gone())
    })
    const line = Buffer.from(`${JSON.stringify({ ...request, body })}\n`)
    for (let at = 0; at < line.length; at += PIECE) socket.write(line.subarray(at, at + PIECE))
  })
}

function connectAgentd(): Duplex {
  if (!local) return connect(config.agentdSocket)
  const [socket, agentdSide] = duplexPair()
  socket.once('close', () => agentdSide.destroy())
  agentdSide.once('close', () => socket.destroy())
  local.serve(agentdSide)
  return socket
}

type Own = { id: string; name: string }
export type BotFiles = Record<string, string>
export type Change = z.output<typeof Change>
export type Stream = { send: (line: string) => void; close: () => void }
