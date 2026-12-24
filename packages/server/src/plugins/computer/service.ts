import type { WebSocket as Socket } from '@fastify/websocket'
import type { FastifyRequest } from 'fastify'
import { SCREEN_PORT } from '@openhut/runtime/contract.ts'
import { sleep } from '../../server/bots/sleep.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { agentd, computerEvents, forgetPort, portOf, type Hop } from '../../computers/runtime.ts'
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
  async events({ socket, req, botId }: { socket: Socket; req: FastifyRequest; botId: string }): Promise<void> {
    try {
      const { actor, row } = await allowed({ req, botId })
      const org = orgScope.current()
      const viewer: Viewer = { say: (message) => socket.send(JSON.stringify(message)) }
      const others = viewers.get(botId) ?? new Set()
      viewers.set(botId, others.add(viewer))
      viewer.say(holdFor({ botId, viewer }))
      let open = true
      let reopen: NodeJS.Timeout | undefined
      const start = () => computerEvents({ id: botId, onLine: (line) => { if (open) socket.send(line) }, onEnd: () => { if (open) reopen = setTimeout(() => { stream = start() }, REOPEN_MS) } })
      let stream = start()
      socket.on('message', (data) => {
        const line = String(data)
        if (line.length > MAX_LINE) return socket.close(1009, 'That message is too long.')
        if (line === '{"type":"input"}') return idle({ botId, viewer })
        const held = /^\{"type":"hold","held":(true|false)\}$/.exec(line)?.[1]
        if (held === 'true') void orgScope.run(org, () => take({ botId, viewer, actor, name: row.name, org })).catch(() => socket.close(1011, 'Couldn\'t pause the bot.'))
        if (held === 'false' && holds.get(botId)?.viewer === viewer) void orgScope.run(org, () => letGo(botId))
      })
      socket.on('error', () => socket.close())
      socket.on('close', () => {
        open = false
        clearTimeout(reopen)
        stream.close()
        others.delete(viewer)
        if (!others.size && viewers.get(botId) === others) viewers.delete(botId)
        if (holds.get(botId)?.viewer === viewer) void orgScope.run(org, () => letGo(botId))
      })
    } catch (error) {
      refuse({ socket, error })
    }
  },

  async screen({ socket, req, botId }: { socket: Socket; req: FastifyRequest; botId: string }): Promise<void> {
    try {
      const { row } = await allowed({ req, botId })
      const org = orgScope.current()
      if (socket.readyState !== socket.OPEN) return
      screens.set(socket, org)
      keepAlive(socket, () => screens.delete(socket))
      await sleep.awake(botId)
      if (socket.readyState !== socket.OPEN) return
      await agentd.exec({ id: botId, command: 'agent-browser --screen', timeoutMs: SCREEN_START_MS }).catch(() => undefined)
      const hop = await portOf({ botId, net: row.net, port: SCREEN_PORT })
      if (socket.readyState !== socket.OPEN) return
      relay({ socket, hop, touch: () => void orgScope.run(org, () => sleep.touch(botId)).catch(() => undefined) })
    } catch (error) {
      refuse({ socket, error })
    }
  },
}

async function allowed({ req, botId }: { req: FastifyRequest; botId: string }) {
  if (!sameOrigin(req)) throw new HttpError(403, 'Only the OpenHut app can open a bot\'s computer.')
  const actor = await who(req)
  const row = await botService.requireUse({ actor, id: botId })
  if (row.computer_id) throw new HttpError(409, 'The browser doesn’t work on connected computers yet.')
  if (!row.web_browser) throw new HttpError(409, `Turn on Browser for ${row.name} first.`)
  return { actor, row }
}

function keepAlive(socket: Socket, onClose: () => void): void {
  let alive = true
  const beat = setInterval(() => {
    if (!alive) return socket.terminate()
    alive = false
    socket.ping()
  }, BEAT_MS)
  socket.on('pong', () => { alive = true })
  socket.once('close', () => {
    clearInterval(beat)
    onClose()
  })
  socket.on('error', () => socket.close())
}

function relay({ socket, hop, touch }: { socket: Socket; hop: Hop; touch: () => void }): void {
  // ponytail: relay connects once to websockify and lets the client retry; add upstream retry/timeout here if Boat proxy handshakes stall.
  const url = `${hop.https ? 'wss' : 'ws'}://${hop.host}${hop.port ? `:${hop.port}` : ''}/${hop.query ? `?${hop.query}` : ''}`
  const box = new WebSocket(url, hop.cookie ? { headers: { cookie: hop.cookie } } as never : undefined)
  box.binaryType = 'arraybuffer'
  const early: Buffer[] = []
  let received = false
  let ended = false
  const touching = setInterval(touch, TOUCH_MS)
  const end = () => {
    if (ended) return
    ended = true
    clearInterval(touching)
    box.close()
    socket.close()
  }
  socket.on('message', (data: Buffer) => {
    if (box.readyState === WebSocket.OPEN) box.send(data)
    else if (box.readyState === WebSocket.CONNECTING) early.push(data)
  })
  socket.once('close', end)
  box.addEventListener('open', () => {
    for (const data of early.splice(0)) box.send(data)
  })
  box.addEventListener('message', ({ data }) => {
    received = true
    if (socket.bufferedAmount > MAX_BEHIND) return socket.close(1013, 'The screen fell behind. Reconnecting.')
    socket.send(Buffer.from(data as ArrayBuffer))
  })
  box.addEventListener('error', () => {
    forgetPort(hop)
    socket.close(4502, 'The bot\'s screen isn\'t up yet. It starts when the bot opens its browser.')
  })
  box.addEventListener('close', () => {
    if (!received) forgetPort(hop)
    end()
  })
}

async function take({ botId, viewer, actor, name, org }: { botId: string; viewer: Viewer; actor: Caller; name: string; org: string }): Promise<void> {
  const known = holds.get(botId)
  if (known) stop(known)
  await agentd.computerPause({ id: botId, on: true })
  const renew = setInterval(() => void orgScope.run(org, async () => {
    await agentd.computerPause({ id: botId, on: true })
    await sleep.touch(botId)
  }).catch(() => undefined), RENEW_MS)
  holds.set(botId, { viewer, actor, name, org, renew })
  idle({ botId, viewer })
  if (!known) emit({ name: 'browser.held', actor, target: { type: 'agent', id: botId, name } })
  announce(botId)
}

async function letGo(botId: string): Promise<void> {
  const known = holds.get(botId)
  if (!known) return
  stop(known)
  holds.delete(botId)
  announce(botId)
  emit({ name: 'browser.released', actor: known.actor, target: { type: 'agent', id: botId, name: known.name } })
  await agentd.computerPause({ id: botId, on: false }).catch(() => undefined)
}

function idle({ botId, viewer }: { botId: string; viewer: Viewer }): void {
  const known = holds.get(botId)
  if (known?.viewer !== viewer) return
  clearTimeout(known.idle)
  known.idle = setTimeout(() => void orgScope.run(known.org, () => letGo(botId)), HOLD_IDLE_MS)
}

function stop(hold: Hold): void {
  clearTimeout(hold.idle)
  clearInterval(hold.renew)
}

function announce(botId: string): void {
  for (const viewer of viewers.get(botId) ?? []) viewer.say(holdFor({ botId, viewer }))
}

function holdFor({ botId, viewer }: { botId: string; viewer: Viewer }) {
  return { type: 'hold', held: holds.has(botId), mine: holds.get(botId)?.viewer === viewer }
}

function refuse({ socket, error }: { socket: Socket; error: unknown }): void {
  socket.close(4000 + (error instanceof HttpError ? error.status : 500), messageOf(error).slice(0, MAX_REASON))
}
