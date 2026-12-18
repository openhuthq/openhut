import type { WebSocket as Socket } from '@fastify/websocket'
import type { FastifyRequest } from 'fastify'
import { SCREEN_PORT } from '../../agentd/network/ports.ts'
import { sleep } from '../../server/agents/sleep.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { agentd, computerEvents, forgetPort, portOf, type Hop } from '../../server/platform/agentd.ts'
import { emit, listen } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { sameOrigin } from '../../server/platform/live-service.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { who, type Caller } from '../../server/team/identity.ts'

export const HOLD_IDLE_MS = 120_000
export const RENEW_MS = 60_000
const TOUCH_MS = 30_000
const SCREEN_START_MS = 30_000
const BEAT_MS = 20_000
const REOPEN_MS = 1000
const MAX_LINE = 256
const MAX_REASON = 120
const MAX_BEHIND = 8 << 20

type Viewer = { say: (message: object) => void }
type Hold = { viewer: Viewer; actor: Caller; name: string; org: string; idle?: NodeJS.Timeout; renew: NodeJS.Timeout }
const viewers = new Map<string, Set<Viewer>>()
const holds = new Map<string, Hold>()
const screens = new Map<Socket, string>()

listen(({ name }) => {
  if (name !== 'credits.out') return
  const org = orgScope.current()
  for (const [socket, team] of screens) if (org === team) socket.close(4402, 'Out of compute credits. See Billing for hosting options.')
})

export const computerService = {
  async events({ socket, req, agentId }: { socket: Socket; req: FastifyRequest; agentId: string }): Promise<void> {
    try {
      const { actor, row } = await allowed({ req, agentId })
      const org = orgScope.current()
      const viewer: Viewer = { say: (message) => socket.send(JSON.stringify(message)) }
      const others = viewers.get(agentId) ?? new Set()
      viewers.set(agentId, others.add(viewer))
      viewer.say(holdFor({ agentId, viewer }))
      let open = true
      let reopen: NodeJS.Timeout | undefined
      const start = () => computerEvents({ id: agentId, onLine: (line) => { if (open) socket.send(line) }, onEnd: () => { if (open) reopen = setTimeout(() => { stream = start() }, REOPEN_MS) } })
      let stream = start()
      socket.on('message', (data) => {
        const line = String(data)
        if (line.length > MAX_LINE) return socket.close(1009, 'That message is too long.')
        if (line === '{"type":"input"}') return idle({ agentId, viewer })
        const held = /^\{"type":"hold","held":(true|false)\}$/.exec(line)?.[1]
        if (held === 'true') void orgScope.run(org, () => take({ agentId, viewer, actor, name: row.name, org })).catch(() => socket.close(1011, 'Couldn\'t pause the agent.'))
        if (held === 'false' && holds.get(agentId)?.viewer === viewer) void orgScope.run(org, () => letGo(agentId))
      })
      socket.on('close', () => {
        open = false
        clearTimeout(reopen)
        stream.close()
        others.delete(viewer)
        if (!others.size && viewers.get(agentId) === others) viewers.delete(agentId)
        if (holds.get(agentId)?.viewer === viewer) void orgScope.run(org, () => letGo(agentId))
      })
    } catch (error) {
      refuse({ socket, error })
    }
  },

  async screen({ socket, req, agentId }: { socket: Socket; req: FastifyRequest; agentId: string }): Promise<void> {
    try {
      const { row } = await allowed({ req, agentId })
      const org = orgScope.current()
      if (socket.readyState !== socket.OPEN) return
      screens.set(socket, org)
      socket.once('close', () => screens.delete(socket))
      await sleep.awake(agentId)
      if (socket.readyState !== socket.OPEN) return
      await agentd.exec({ id: agentId, command: 'agent-browser --screen', timeoutMs: SCREEN_START_MS }).catch(() => undefined)
      const hop = await portOf({ agentId, net: row.net, port: SCREEN_PORT })
      if (socket.readyState !== socket.OPEN) return
      relay({ socket, hop, touch: () => void orgScope.run(org, () => sleep.touch(agentId)).catch(() => undefined) })
    } catch (error) {
      refuse({ socket, error })
    }
  },
}

async function allowed({ req, agentId }: { req: FastifyRequest; agentId: string }) {
  if (!sameOrigin(req)) throw new HttpError(403, 'Only the OpenHut app can open an agent\'s computer.')
  const actor = await who(req)
  const row = await agentService.requireUse({ actor, id: agentId })
  if (row.ssh) throw new HttpError(409, 'Browser access requires a Cloud computer.')
  if (!row.web_browser) throw new HttpError(409, `Turn on Browser for ${row.name} first.`)
  return { actor, row }
}

function relay({ socket, hop, touch }: { socket: Socket; hop: Hop; touch: () => void }): void {
  const url = `${hop.https ? 'wss' : 'ws'}://${hop.host}${hop.port ? `:${hop.port}` : ''}/${hop.query ? `?${hop.query}` : ''}`
  const box = new WebSocket(url, hop.cookie ? { headers: { cookie: hop.cookie } } as never : undefined)
  box.binaryType = 'arraybuffer'
  const early: Buffer[] = []
  let alive = true
  const beat = setInterval(() => {
    if (!alive) return socket.terminate()
    alive = false
    socket.ping()
  }, BEAT_MS)
  const touching = setInterval(touch, TOUCH_MS)
  const end = () => {
    clearInterval(beat)
    clearInterval(touching)
    box.close()
    socket.close()
  }
  socket.on('pong', () => { alive = true })
  socket.on('message', (data: Buffer) => {
    if (box.readyState === WebSocket.OPEN) box.send(data)
    else early.push(data)
  })
  socket.on('close', end)
  box.addEventListener('open', () => {
    for (const data of early.splice(0)) box.send(data)
  })
  box.addEventListener('message', ({ data }) => {
    if (socket.bufferedAmount > MAX_BEHIND) return socket.close(1013, 'The screen fell behind. Reconnecting.')
    socket.send(Buffer.from(data as ArrayBuffer))
  })
  box.addEventListener('error', () => {
    forgetPort(hop)
    socket.close(4502, 'The agent\'s screen isn\'t up yet. It starts when the agent opens its browser.')
  })
  box.addEventListener('close', end)
}

async function take({ agentId, viewer, actor, name, org }: { agentId: string; viewer: Viewer; actor: Caller; name: string; org: string }): Promise<void> {
  const known = holds.get(agentId)
  if (known) stop(known)
  await agentd.computerPause({ id: agentId, on: true })
  const renew = setInterval(() => void orgScope.run(org, async () => {
    await agentd.computerPause({ id: agentId, on: true })
    await sleep.touch(agentId)
  }).catch(() => undefined), RENEW_MS)
  holds.set(agentId, { viewer, actor, name, org, renew })
  idle({ agentId, viewer })
  if (!known) emit({ name: 'browser.held', actor, target: { type: 'agent', id: agentId, name } })
  announce(agentId)
}

async function letGo(agentId: string): Promise<void> {
  const known = holds.get(agentId)
  if (!known) return
  stop(known)
  holds.delete(agentId)
  announce(agentId)
  emit({ name: 'browser.released', actor: known.actor, target: { type: 'agent', id: agentId, name: known.name } })
  await agentd.computerPause({ id: agentId, on: false }).catch(() => undefined)
}

function idle({ agentId, viewer }: { agentId: string; viewer: Viewer }): void {
  const known = holds.get(agentId)
  if (known?.viewer !== viewer) return
  clearTimeout(known.idle)
  known.idle = setTimeout(() => void orgScope.run(known.org, () => letGo(agentId)), HOLD_IDLE_MS)
}

function stop(hold: Hold): void {
  clearTimeout(hold.idle)
  clearInterval(hold.renew)
}

function announce(agentId: string): void {
  for (const viewer of viewers.get(agentId) ?? []) viewer.say(holdFor({ agentId, viewer }))
}

function holdFor({ agentId, viewer }: { agentId: string; viewer: Viewer }) {
  return { type: 'hold', held: holds.has(agentId), mine: holds.get(agentId)?.viewer === viewer }
}

function refuse({ socket, error }: { socket: Socket; error: unknown }): void {
  socket.close(4000 + (error instanceof HttpError ? error.status : 500), messageOf(error).slice(0, MAX_REASON))
}
