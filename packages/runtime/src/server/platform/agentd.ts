import { connect } from 'node:net'
import { duplexPair, type Duplex } from 'node:stream'
import * as z from 'zod/mini'
import { db } from './db.ts'
import { log } from './events.ts'
import { HttpError, messageOf } from './http-error.ts'
import { config } from './config.ts'
import { botApiUrl, botSubnet } from './network.ts'
import { orgScope } from './org-scope.ts'

// On Boat, even reading a file can resume a sleeping computer.
const COMPUTE_COMMANDS = new Set(['resume', 'exec', 'skills', 'read', 'write', 'delete', 'stat'])
const TIMEOUT_MS = 180_000
// Longer than agentd's own limit for a launch, so a slow wake ends with agentd's answer.
const WAKE_MS = 21 * 60_000
const STATES_MS = 3_000
const MAX_LIVE_LINE = 64 << 10
const Features = z.object({ browser: z.boolean() })
const Failure = z.object({ ok: z.literal(false), error: z.string(), diskTooSmall: z.optional(z.boolean()) })
const Change = z.enum(['created', 'started', 'restarted', 'stopped', 'paused', 'pending', 'none'])
const SERVE = new URL(`../../agentd/serve.${import.meta.url.endsWith('.ts') ? 'ts' : 'mjs'}`, import.meta.url).href
const local = config.agentdInProcess ? await import(SERVE) as typeof import('../../agentd/serve.ts') : undefined
await local?.boot()

export const agentd = {
  health: () => ask({ request: { cmd: 'health' }, doing: 'check its health', schema: z.object({ firewall: z.boolean(), imageReady: z.optional(z.boolean()), gvisor: z.optional(z.boolean()), features: z.optional(Features) }) }),
  ps: () => ask({ request: { cmd: 'ps' }, doing: 'list the bots', schema: z.object({ states: z.record(z.string(), z.string()) }) }),
  cost: ({ id }: { id: string }) => ask({ request: { cmd: 'cost', id }, doing: 'read the bot\'s compute cost', schema: z.object({ usd: z.number(), seconds: z.optional(z.number()), box: z.optional(z.string()) }) }),
  address: ({ id }: { id: string }) => ask({ request: { cmd: 'address', id }, doing: 'find the bot', schema: z.object({ url: z.nullable(z.string()) }) }),
  expose: ({ id, port }: { id: string; port: number }) => ask({ request: { cmd: 'expose', id, port }, doing: 'open the live preview', schema: z.object({ url: z.nullable(z.string()) }) }),
  apply: ({ id, net, files, browser, running, force = false, restart = true }: { id: string; net: number; files: BotFiles; browser: boolean; running: boolean; force?: boolean; restart?: boolean }) =>
    ask({ request: { cmd: 'apply', id, net, files, browser, running, force, restart }, doing: 'set up the bot', schema: z.object({ applied: z.string(), change: Change }) }),
  stop: ({ id }: { id: string }) => ask({ request: { cmd: 'stop', id }, doing: 'stop the bot', schema: z.object({ stopped: z.string() }) }),
  pause: ({ id }: { id: string }) => ask({ request: { cmd: 'pause', id }, doing: 'put the bot to sleep', schema: z.object({ paused: z.boolean() }) }),
  resume: ({ id }: { id: string }) => ask({ request: { cmd: 'resume', id }, timeoutMs: WAKE_MS, doing: 'wake the bot', schema: z.object({ resumed: z.boolean() }) }),
  remove: ({ id, trash = false }: { id: string; trash?: boolean }) => ask({ request: { cmd: 'rm', id, trash }, doing: 'delete the bot', schema: z.object({ removed: z.string() }) }),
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
  const found = Promise.all([agentd.ps(), overSsh()]).then(([reply, own]) => ({ ...reply.states, ...Object.fromEntries(own.map(({ id }) => [id, 'running'])) }), () => undefined)
  states = { at: Date.now(), found }
  return found
}

export function forgetStates(): void {
  states = undefined
}

async function ask<S extends z.ZodMiniType>({ request, body, doing, schema, timeoutMs }: { request: Record<string, unknown>; body?: string; doing: string; schema: S; timeoutMs?: number }): Promise<z.output<S>> {
  const own = config.cloud && request.id && request.cmd !== 'cost' ? await ownComputer(String(request.id)) : undefined
  if (config.cloud && !own && COMPUTE_COMMANDS.has(String(request.cmd))) {
    const { requireComputer } = await import('../team/compute-access.ts')
    await requireComputer()
  }
  if (own && request.cmd === 'rm') await answerOver({ computer: own, request }).catch((err: unknown) => log.warn({ event: 'computer.box_left', agent: String(request.id), error: messageOf(err) }))
  const reply = own && request.cmd !== 'rm' ? await answerOver({ computer: own, request, body }) : await send({ request, body, doing, timeoutMs })
  const failure = z.safeParse(Failure, reply)
  if (failure.success && failure.data.diskTooSmall) throw new HttpError(409, 'The saved files no longer fit on this Cloud computer. Contact support to free up space.')
  if (failure.success) throw new HttpError(502, `OpenHut couldn't ${doing}: ${failure.data.error}. Restart OpenHut and try again.`)
  const parsed = z.safeParse(schema, reply)
  if (!parsed.success) throw new HttpError(502, `OpenHut couldn't ${doing}. Update OpenHut and try again.`)
  return parsed.data
}

function ownComputer(botId: string): Promise<{ id: string; address: string } | undefined> {
  return db.selectFrom('agent').innerJoin('team_computer', 'team_computer.id', 'agent.computer_id').select(['team_computer.id', 'team_computer.address']).where('agent.id', '=', botId).executeTakeFirst()
}

async function answerOver(call: { computer: { id: string; address: string }; request: Record<string, unknown>; body?: string }): Promise<object> {
  const parts = await (await import('../team/hosted.ts')).hosted()
  if (!parts) throw new HttpError(409, 'Your own computers are only available on Cloud.')
  return parts.computers.answer(call)
}

function overSsh(): Promise<{ id: string }[]> {
  return config.cloud ? orgScope.everywhere(() => db.selectFrom('agent').select('id').where('computer_id', 'is not', null).execute()) : Promise.resolve([])
}

function send({ request, body, doing, timeoutMs = TIMEOUT_MS }: { request: Record<string, unknown>; body?: string; doing: string; timeoutMs?: number }): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = connectAgentd()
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
      try { resolve(JSON.parse(buffer)) } catch { reject(new HttpError(502, `OpenHut couldn't ${doing}. Try again.`)) }
    })
    socket.on('error', (err) => {
      clearTimeout(timer)
      log.error({ event: 'agentd.unreachable', error: err.message })
      reject(new HttpError(503, 'Bots can\'t run right now. Restart OpenHut.'))
    })
    socket.on('close', () => {
      clearTimeout(timer)
      reject(new HttpError(503, 'Bots can\'t run right now. Restart OpenHut.'))
    })
    socket.write(`${JSON.stringify({ ...request, body })}\n`)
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

export type BotFiles = Record<string, string>
export type Change = z.output<typeof Change>
export type Stream = { send: (line: string) => void; close: () => void }
