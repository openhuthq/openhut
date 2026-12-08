import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { duplexPair, Readable, type Duplex } from 'node:stream'
import { createWebSocketStream, WebSocket } from 'ws'
import type { Mux } from '@openhut/common/tunnel/mux.ts'
import { db } from '../platform/db.ts'
import { HttpError } from '../platform/http-error.ts'
import { unseal } from '../platform/secrets.ts'
import { agentApiUrl } from '../platform/network.ts'
import { config } from '../platform/config.ts'
import { log } from '../platform/events.ts'
import { HERE } from '../team/home.ts'

export type Link = { mux: Mux; features: { browser: boolean }; gvisor: boolean | null; end: (revoked?: boolean) => void }

const SERVE = new URL(`../../agentd/serve.${import.meta.url.endsWith('.ts') ? 'ts' : 'mjs'}`, import.meta.url).href
const local = config.agentdInProcess ? await import(SERVE) as typeof import('../../agentd/serve.ts') : undefined
await local?.boot()
const links = new Map<string, Link>()
const waiting = new Set<() => void>()
const relayed = new Map<number, string>()
const gateways = new Map<string, number>()
export const MAX_GATEWAY_STREAMS = 512
const OFFLINE = 'The computer that runs this agent is offline. Start it, or move the agent to another computer.'

const boxes = new Map<string, string>()

const ACP_BEAT_MS = 15_000
const ACP_SILENT_MS = 60_000

export const forward = {
  link({ computer, link }: { computer: string; link: Link }): void {
    links.get(computer)?.end()
    links.set(computer, link)
    if (computer === HERE) for (const wake of waiting) wake()
  },

  unlink({ computer, link, revoked = false }: { computer: string; link?: Link; revoked?: boolean }): void {
    const held = links.get(computer)
    if (!held || (link && held !== link)) return
    links.delete(computer)
    held.end(revoked)
  },

  linked: (computer: string): Link | undefined => links.get(computer),

  gateway({ computer, stream }: { computer: string; stream: Duplex }): void {
    const open = gateways.get(computer) ?? 0
    if (open >= MAX_GATEWAY_STREAMS) {
      stream.destroy()
      return
    }
    gateways.set(computer, open + 1)
    if (open + 1 === MAX_GATEWAY_STREAMS) log.warn({ event: 'computer.gateway_full', computer, streams: MAX_GATEWAY_STREAMS })
    stream.once('close', () => gateways.set(computer, (gateways.get(computer) ?? 1) - 1))
    const gateway = connect(config.gatewayPort, '127.0.0.1')
    gateway.once('connect', () => {
      const port = gateway.localPort
      if (!port) return gateway.destroy()
      relayed.set(port, computer)
      gateway.once('close', () => relayed.delete(port))
      stream.pipe(gateway).pipe(stream)
    })
    gateway.on('error', () => stream.destroy())
    gateway.on('close', () => stream.destroy())
    stream.on('error', () => gateway.destroy())
    stream.on('close', () => gateway.destroy())
  },

  gatewayFull: (computer: string): boolean => (gateways.get(computer) ?? 0) >= MAX_GATEWAY_STREAMS,

  relayedFrom: (port: number | undefined): string | undefined => port === undefined ? undefined : relayed.get(port),

  online: (computer: string): boolean => links.has(computer) || (computer === HERE && !links.size && !config.hereTokenSha256),

  ready({ on, ms }: { on: string; ms: number }): Promise<boolean> {
    if (links.has(on) || on !== HERE || !config.hereTokenSha256) return Promise.resolve(true)
    return new Promise((resolve) => {
      const wake = () => {
        clearTimeout(timer)
        waiting.delete(wake)
        resolve(true)
      }
      const timer = setTimeout(() => {
        waiting.delete(wake)
        resolve(false)
      }, ms)
      waiting.add(wake)
    })
  },

  computers: (): string[] => links.size ? [...links.keys()] : [HERE],

  async computerOf(agentId: string | undefined): Promise<string> {
    if (!agentId) return HERE
    const row = await db.selectFrom('agent').select('runs_on').where('id', '=', agentId).executeTakeFirst()
    return row?.runs_on ?? HERE
  },

  open({ on, request }: { on: string; request: Record<string, unknown> }): Duplex {
    const link = links.get(on)
    if (link) return link.mux.open(request)
    if (on !== HERE) throw new HttpError(503, OFFLINE)
    if (request.to === 'agentd' && !config.hereTokenSha256) return localAgentd()
    throw new HttpError(503, OFFLINE)
  },

  async acp({ agent, signal }: { agent: { id: string; net: number; channel_key: string }; signal?: AbortSignal }): Promise<Duplex> {
    const on = await forward.computerOf(agent.id)
    const headers = { authorization: `Bearer ${unseal(agent.channel_key)}` }
    const direct = !links.has(on) && on === HERE
    const ws = direct
      ? new WebSocket(`${(await baseOf(agent)).replace(/^http/, 'ws')}/acp`, { headers })
      : new WebSocket('ws://agent/acp', { headers, createConnection: () => forward.open({ on, request: { to: 'agent', net: agent.net } }) as never })
    await new Promise<void>((resolve, reject) => {
      const fail = (err: unknown) => {
        if (direct) boxes.delete(agent.id)
        ws.terminate()
        reject(err instanceof Error ? err : new Error(String(err)))
      }
      ws.once('open', () => resolve())
      ws.once('error', fail)
      ws.once('unexpected-response', (_req, res) => fail(new Error(`The agent answered ${res.statusCode}.`)))
      signal?.addEventListener('abort', () => fail(signal.reason), { once: true })
    })
    let heard = Date.now()
    const hear = () => { heard = Date.now() }
    ws.on('ping', hear).on('pong', hear).on('message', hear)
    const beat = setInterval(() => Date.now() - heard > ACP_SILENT_MS ? ws.terminate() : ws.ping(), ACP_BEAT_MS)
    ws.once('close', () => clearInterval(beat))
    const stream = createWebSocketStream(ws)
    stream.on('error', () => stream.destroy())
    return stream
  },

  async fetch({ agent, path, init }: { agent: { id: string; net: number }; path: string; init: RequestInit }): Promise<Response> {
    const on = await forward.computerOf(agent.id)
    if (!links.has(on) && on === HERE) return fetch(`${await baseOf(agent)}${path}`, init).catch((err: unknown) => { boxes.delete(agent.id); throw err })
    const socket = forward.open({ on, request: { to: 'agent', net: agent.net } })
    return new Promise((resolve, reject) => {
      const req = httpRequest(`http://agent${path}`, { method: init.method, headers: init.headers as Record<string, string>, createConnection: () => socket, signal: init.signal ?? undefined }, (res) => {
        const headers = new Headers()
        for (const [name, value] of Object.entries(res.headers)) if (typeof value === 'string') headers.set(name, value)
        resolve(new Response(res.statusCode === 204 ? null : Readable.toWeb(res) as ReadableStream<Uint8Array>, { status: res.statusCode, headers }))
      })
      req.on('error', reject)
      req.end(typeof init.body === 'string' ? init.body : undefined)
    })
  },
}

async function baseOf(agent: { id: string; net: number }): Promise<string> {
  if (!config.cloud) return agentApiUrl(agent.net)
  const known = boxes.get(agent.id)
  if (known) return known
  const { agentd } = await import('../platform/agentd.ts')
  const { url } = await agentd.address({ id: agent.id })
  if (!url) throw new HttpError(503, 'This agent is still starting.')
  boxes.set(agent.id, url)
  return url
}

function localAgentd(): Duplex {
  if (!local) return connect(config.agentdSocket)
  const [socket, agentdSide] = duplexPair()
  socket.once('close', () => agentdSide.destroy())
  agentdSide.once('close', () => socket.destroy())
  local.serve(agentdSide)
  return socket
}
