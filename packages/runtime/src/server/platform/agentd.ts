import type { Duplex } from 'node:stream'
import * as z from 'zod/mini'
import { log } from './events.ts'
import { HttpError } from './http-error.ts'
import { db } from './db.ts'
import { forward } from '../relay/forward.ts'
import { HERE } from '../team/home.ts'

const TIMEOUT_MS = 180_000
const STATES_MS = 3_000
const LINK_WAIT_MS = 60_000
const MAX_LIVE_LINE = 8 << 20
const Features = z.object({ browser: z.boolean() })
const Failure = z.object({ ok: z.literal(false), error: z.string() })
const Change = z.enum(['created', 'started', 'restarted', 'stopped', 'paused', 'pending', 'none'])
type On = { on?: string }

export const agentd = {
  health: ({ on = HERE }: On = {}) => ask({ on, wait: false, request: { cmd: 'health' }, doing: 'check its health', schema: z.object({ firewall: z.boolean(), imageReady: z.optional(z.boolean()), gvisor: z.optional(z.boolean()), features: z.optional(Features) }) }),
  ps: ({ on = HERE }: On = {}) => ask({ on, wait: false, request: { cmd: 'ps' }, doing: 'list the agents', schema: z.object({ states: z.record(z.string(), z.string()) }) }),
  costs: () => ask({ request: { cmd: 'costs' }, doing: 'read the agents\' compute cost', schema: z.object({ costs: z.record(z.string(), z.number()) }) }),
  address: ({ id }: { id: string }) => ask({ request: { cmd: 'address', id }, doing: 'find the agent', schema: z.object({ url: z.nullable(z.string()) }) }),
  expose: ({ id, port }: { id: string; port: number }) => ask({ request: { cmd: 'expose', id, port }, doing: 'open the live preview', schema: z.object({ url: z.nullable(z.string()) }) }),
  apply: ({ id, harness, net, files, browser, running, force = false, restart = true, on }: { id: string; harness?: Harness; net: number; files: AgentFiles; browser: boolean; running: boolean; force?: boolean; restart?: boolean } & On) =>
    ask({ on, request: { cmd: 'apply', id, harness, net, files, browser, running, force, restart }, doing: 'set up the agent', schema: z.object({ applied: z.string(), change: Change }) }),
  stop: ({ id, on }: { id: string } & On) => ask({ on, request: { cmd: 'stop', id }, doing: 'stop the agent', schema: z.object({ stopped: z.string() }) }),
  pause: ({ id, on }: { id: string } & On) => ask({ on, request: { cmd: 'pause', id }, doing: 'put the agent to sleep', schema: z.object({ paused: z.boolean() }) }),
  resume: ({ id, on }: { id: string } & On) => ask({ on, request: { cmd: 'resume', id }, doing: 'wake the agent', schema: z.object({ resumed: z.boolean() }) }),
  processes: ({ id, on }: { id: string } & On) => ask({ on, wait: false, request: { cmd: 'top', id }, doing: 'list the agent\'s processes', schema: z.object({ processes: z.array(z.string()) }) }),
  remove: ({ id, trash = false, on }: { id: string; trash?: boolean } & On) => ask({ on, request: { cmd: 'rm', id, trash }, doing: 'delete the agent', schema: z.object({ removed: z.string() }) }),
  skills: ({ id }: { id: string }) => ask({ request: { cmd: 'skills', id }, doing: 'list the skills', schema: z.object({ skills: z.array(z.object({ path: z.string(), head: z.string() })), bundled: z.string() }) }),
  read: async ({ id, path }: { id: string; path: string }): Promise<Buffer | null> => {
    const { body } = await ask({ request: { cmd: 'read', id, path }, doing: 'read the file', schema: z.object({ body: z.nullable(z.string()) }) })
    return body === null ? null : Buffer.from(body, 'base64')
  },
  write: ({ id, path, body, create, replace }: { id: string; path: string; body: Buffer | string; create?: boolean; replace?: boolean }) =>
    ask({ request: { cmd: 'write', id, path, create, replace }, body: Buffer.from(body).toString('base64'), doing: 'save the file in the agent\'s home', schema: z.object({ path: z.string() }) }),
  delete: ({ id, paths }: { id: string; paths: string[] }) => ask({ request: { cmd: 'delete', id, paths }, doing: 'delete the files', schema: z.object({ removed: z.array(z.string()) }) }),
  stat: ({ id, paths }: { id: string; paths: string[] }) => ask({ request: { cmd: 'stat', id, paths }, doing: 'look for the files', schema: z.object({ files: z.array(z.object({ path: z.string(), size: z.number() })) }) }),
  acpSession: ({ id, key, set }: { id: string; key: string; set?: string }) => ask({ request: { cmd: 'acp-session', id, key, set }, doing: 'find the agent\'s session', schema: z.object({ session: z.nullable(z.string()) }) }),
  usage: async ({ since }: { since: number }) => ({
    usage: (await everywhere((on) => ask({ on, wait: false, request: { cmd: 'usage', since }, doing: 'read the agents\' usage', schema: z.object({ usage: z.record(z.string(), z.number()) }) }).then((reply) => reply.usage))) ?? {},
  }),
}

export async function openAcp({ id }: { id: string }): Promise<Duplex> {
  const socket = forward.open({ on: await forward.computerOf(id), request: { to: 'agentd' } })
  socket.write(`${JSON.stringify({ cmd: 'acp', id })}\n`)
  return socket
}

export function liveBrowser({ id, fps, onLine, onEnd }: { id: string; fps: number; onLine: (line: string) => void; onEnd: () => void }): Stream {
  return stream({ id, request: { cmd: 'browser-live', id, fps }, onLine, onEnd })
}

function stream({ id, request, onLine, onEnd }: { id: string; request: Record<string, unknown>; onLine: (line: string) => void; onEnd: () => void }): Stream {
  let socket: Duplex | undefined
  let closed = false
  let pending = ''
  forward.computerOf(id).then((on) => {
    socket = forward.open({ on, request: { to: 'agentd' } })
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

export async function features({ on = HERE }: On = {}): Promise<z.output<typeof Features>> {
  return (await agentd.health({ on }).catch(() => undefined))?.features ?? { browser: false }
}

let states: { at: number; found: Promise<Record<string, string> | undefined> } | undefined

export function containerStates(): Promise<Record<string, string> | undefined> {
  if (states && Date.now() - states.at < STATES_MS) return states.found
  const found = everywhere((on) => agentd.ps({ on }).then((reply) => reply.states))
  states = { at: Date.now(), found }
  return found
}

export function forgetStates(): void {
  states = undefined
}

async function everywhere<T>(each: (on: string) => Promise<Record<string, T>>): Promise<Record<string, T> | undefined> {
  const runsOn = new Map((await db.selectFrom('agent').select(['id', 'runs_on']).execute()).map((row) => [row.id, row.runs_on ?? HERE]))
  const settled = await Promise.all(forward.computers().map(async (on) => ({ on, said: await each(on).catch(() => undefined) })))
  if (settled.every(({ said }) => !said)) return undefined
  return Object.fromEntries(settled.flatMap(({ on, said }) => Object.entries(said ?? {}).filter(([id]) => runsOn.get(id) === on)))
}

async function ask<S extends z.ZodMiniType>({ on, wait = true, request, body, doing, schema }: { on?: string; wait?: boolean; request: Record<string, unknown>; body?: string; doing: string; schema: S }): Promise<z.output<S>> {
  const computer = on ?? await forward.computerOf(typeof request.id === 'string' ? request.id : undefined)
  if (wait && !await forward.ready({ on: computer, ms: LINK_WAIT_MS })) throw new HttpError(503, 'Agents can\'t run on this computer right now. OpenHut keeps trying.')
  const reply = await send({ on: computer, request, body, doing })
  const failure = z.safeParse(Failure, reply)
  if (failure.success) throw new HttpError(502, `OpenHut couldn't ${doing}: ${failure.data.error}. Restart OpenHut and try again.`)
  const parsed = z.safeParse(schema, reply)
  if (!parsed.success) throw new HttpError(502, `OpenHut couldn't ${doing}. Update OpenHut on this computer and try again.`)
  return parsed.data
}

function send({ on, request, body = '', doing }: { on: string; request: Record<string, unknown>; body?: string; doing: string }): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = forward.open({ on, request: { to: 'agentd' } })
    let buffer = ''
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new HttpError(504, `OpenHut didn't ${doing} in time. Try again.`))
    }, TIMEOUT_MS)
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
      reject(new HttpError(503, 'Agents can\'t run on this computer right now. Restart OpenHut on it.'))
    })
    socket.on('close', () => {
      clearTimeout(timer)
      reject(new HttpError(503, 'The computer that runs this agent went offline. Try again when it\'s back.'))
    })
    socket.write(`${JSON.stringify(request)}\n${body && `${body}\n`}`)
  })
}

export type AgentFiles = Record<string, string>
export type Harness = 'hermes' | 'claude-code'
export type Change = z.output<typeof Change>
export type Stream = { send: (line: string) => void; close: () => void }
