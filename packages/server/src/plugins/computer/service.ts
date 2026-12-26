import { execFile } from 'node:child_process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { WebSocket as Socket } from '@fastify/websocket'
import type { FastifyRequest } from 'fastify'
import { WebSocket as UpstreamSocket } from 'ws'
import { SETUP } from '@openhut/runtime/contract.ts'
import { link } from '../../computers/link.ts'
import { computers } from '../../computers/computers.ts'
import { agentd, browserCastStream } from '../../computers/runtime.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { config } from '../../server/platform/config.ts'
import { db } from '../../server/platform/db.ts'
import { emit, listen, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { sameOrigin } from '../../server/platform/live-service.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { requireComputer } from '../../server/team/compute-access.ts'
import { hosted } from '../../server/team/hosted.ts'
import { who, type Caller } from '../../server/team/identity.ts'
import { browserArgs } from './args.ts'
import { browsers, type BrowserSession } from './browsers.ts'
import { steelCastUrl, steelViewHtml } from './steel.ts'

const runFile = promisify(execFile)

export const HOLD_IDLE_MS = 120_000
export const SESSION_IDLE_MS = 180_000
const BEAT_MS = 20_000
const COMMAND_TIMEOUT_MS = 60_000
const MAX_OUTPUT = 40_000
const MAX_LINE = 256
const MAX_REASON = 120

type Viewer = { socket: Socket; org: string; active: boolean; say: (message: object) => void }
type Hold = { viewer: Viewer; actor: Caller; name: string; org: string; idle?: NodeJS.Timeout }
type Active = { session: BrowserSession; org: string; remote: boolean; idle?: NodeJS.Timeout; closing?: Promise<void> }

const viewers = new Map<string, Set<Viewer>>()
const holds = new Map<string, Hold>()
const sessions = new Map<string, Active>()
const removing = new Set<string>()
const opening = new Map<string, Promise<Active>>()
let seq = 0

listen(({ name }) => {
  if (name !== 'credits.out') return
  const org = orgScope.current()
  for (const [botId, active] of [...sessions]) {
    if (active.org === org && !active.remote) void closeSession(botId)
  }
  for (const [botId, list] of viewers) {
    if (sessions.get(botId)?.remote) continue
    for (const viewer of list) {
      if (viewer.org === org && viewer.active) viewer.socket.close(4402, 'Out of compute credits. See Billing for hosting options.')
    }
  }
})

export const computerService = {
  async events({ socket, req, botId, open: wantOpen = false }: { socket: Socket; req: FastifyRequest; botId: string; open?: boolean }): Promise<void> {
    try {
      const { actor, row } = await allowed({ req, botId })
      const org = orgScope.current()
      if (socket.readyState !== socket.OPEN) return
      const viewer: Viewer = { socket, org, active: wantOpen, say: (message) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message)) } }
      const others = viewers.get(botId) ?? new Set()
      viewers.set(botId, others.add(viewer))
      keepAlive(socket)
      viewer.say(holdFor({ botId, viewer }))
      if (wantOpen) {
        const active = await ensureSession({ botId, org })
        if (socket.readyState === socket.OPEN) viewer.say({ type: 'live', url: liveUrlFor({ active, control: false }) })
      } else {
        const existing = sessions.get(botId)
        if (existing) viewer.say({ type: 'live', url: liveUrlFor({ active: existing, control: false }) })
      }
      socket.on('message', (data) => {
        const line = String(data)
        if (line.length > MAX_LINE) return socket.close(1009, 'That message is too long.')
        if (line === '{"type":"input"}') {
          idleHold({ botId, viewer })
          touchSession(botId)
          return
        }
        const held = /^\{"type":"hold","held":(true|false)\}$/.exec(line)?.[1]
        if (held === 'true') void orgScope.run(org, () => take({ botId, viewer, actor, name: row.name, org })).catch((err: unknown) => refuse({ socket, error: err }))
        if (held === 'false' && holds.get(botId)?.viewer === viewer) void orgScope.run(org, () => letGo(botId))
      })
      socket.on('close', () => {
        others.delete(viewer)
        if (!others.size && viewers.get(botId) === others) viewers.delete(botId)
        if (holds.get(botId)?.viewer === viewer) void orgScope.run(org, () => letGo(botId))
        touchSession(botId)
      })
    } catch (error) {
      refuse({ socket, error })
    }
  },

  async run({ botId, args: asked }: { botId: string; args: string[] }): Promise<{ text: string; isError: boolean }> {
    if (!asked.length) throw new HttpError(400, 'Give a browser command, like ["open", "https://example.com"] or ["snapshot", "-i"].')
    const args = browserArgs(asked)
    if (holds.has(botId)) return { text: 'A person is using this browser in OpenHut right now. Wait a minute, then try again.', isError: true }
    const row = await db.selectFrom('agent').select(['web_browser', 'name']).where('id', '=', botId).executeTakeFirst()
    if (!row?.web_browser) throw new HttpError(409, `Turn on Browser for ${row?.name ?? 'this bot'} first.`)
    const org = orgScope.current()
    const active = await ensureSession({ botId, org })
    const id = `b_${++seq}`
    const action = args[0] ?? ''
    const url = action === 'open' || action === 'navigate' ? (args[1] ?? '') : ''
    broadcast(botId, { type: 'command', id, action, url })
    try {
      if (active.remote) {
        const result = await agentd.browserRun({ id: botId, sessionId: active.session.id, args })
        broadcast(botId, { type: 'result', id })
        touchSession(botId)
        return result
      }
      const { stdout, stderr } = await runFile(config.agentBrowser, ['--session', active.session.id, '--cdp', active.session.cdpUrl, ...args], {
        timeout: COMMAND_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT * 2,
        env: browserEnv(),
      })
      broadcast(botId, { type: 'result', id })
      touchSession(botId)
      const combined = `${stdout}${stderr ? `\n${stderr}` : ''}`.trim()
      return { text: combined.slice(0, MAX_OUTPUT) || 'Done.', isError: false }
    } catch (err) {
      broadcast(botId, { type: 'result', id })
      touchSession(botId)
      const detail = err as { stdout?: string; stderr?: string; message?: string }
      const out = `${detail.stdout ?? ''}\n${detail.stderr ?? ''}`.trim() || detail.message || 'The browser command failed.'
      return { text: out.slice(0, MAX_OUTPUT), isError: true }
    }
  },

  async view({ req, botId, interactive }: { req: FastifyRequest; botId: string; interactive: boolean }): Promise<string> {
    await allowed({ req, botId })
    const active = sessions.get(botId)
    if (!active || active.closing) throw new HttpError(409, 'No browser session is open for this bot.')
    const control = interactive && holds.has(botId)
    if (active.remote) return (await agentd.browserView({ id: botId, interactive: control })).html
    if (!config.steelUrl) throw new HttpError(404, 'Live browser view is not hosted on this server.')
    return steelViewHtml({ baseUrl: config.steelUrl, interactive: control })
  },

  async cast({ socket, req, botId, query }: { socket: Socket; req: FastifyRequest; botId: string; query: string }): Promise<void> {
    try {
      await allowed({ req, botId })
      const active = sessions.get(botId)
      if (!active || active.closing) throw new HttpError(409, 'No browser session is open for this bot.')
      if (socket.readyState !== socket.OPEN) return
      if (active.remote) {
        const own = await computers.of(botId)
        if (!own) throw new HttpError(409, 'That computer is no longer connected.')
        if (sessions.get(botId) !== active || active.closing) return socket.close()
        const tunnel = browserCastStream({ own, id: botId, sessionId: active.session.id, query })
        createInterface({ input: tunnel }).on('line', (line) => {
          try {
            const frame = JSON.parse(line) as { bin?: boolean; data?: string }
            if (sessions.get(botId) === active && !active.closing && typeof frame.data === 'string' && socket.readyState === socket.OPEN) {
              socket.send(Buffer.from(frame.data, 'base64'), { binary: !!frame.bin })
            }
          } catch {}
        })
        tunnel.on('close', () => { if (socket.readyState === socket.OPEN) socket.close() })
        tunnel.on('error', () => { if (socket.readyState === socket.OPEN) socket.close(1011, 'Browser stream failed.') })
        socket.on('message', (data, binary) => {
          if (sessions.get(botId) !== active || active.closing || !holds.has(botId) || tunnel.destroyed) return
          const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer)
          tunnel.write(`${JSON.stringify({ bin: binary, data: buf.toString('base64') })}\n`)
        })
        socket.on('close', () => tunnel.destroy())
        socket.on('error', () => tunnel.destroy())
        return
      }
      if (!config.steelUrl) throw new HttpError(404, 'Live browser stream is not hosted on this server.')
      const upstream = new UpstreamSocket(steelCastUrl({ baseUrl: config.steelUrl, query }), {
        headers: { 'x-openhut-session': active.session.id },
      })
      upstream.on('message', (data, binary) => {
        if (sessions.get(botId) === active && !active.closing && socket.readyState === socket.OPEN) socket.send(data, { binary })
      })
      upstream.on('close', () => { if (socket.readyState === socket.OPEN) socket.close() })
      upstream.on('error', () => { if (socket.readyState === socket.OPEN) socket.close(1011, 'Browser stream failed.') })
      socket.on('message', (data, binary) => {
        if (sessions.get(botId) !== active || active.closing || !holds.has(botId)) return
        if (upstream.readyState === UpstreamSocket.OPEN) upstream.send(data, { binary })
      })
      socket.on('close', () => { if (upstream.readyState === UpstreamSocket.OPEN || upstream.readyState === UpstreamSocket.CONNECTING) upstream.close() })
      socket.on('error', () => upstream.close())
    } catch (error) {
      refuse({ socket, error })
    }
  },

  close: closeSession,

  async remove(botId: string, removeBot: () => Promise<void>) {
    if (removing.has(botId)) throw new HttpError(409, 'This bot is already being deleted.')
    removing.add(botId)
    try {
      await opening.get(botId)?.catch(() => {})
      for (const viewer of viewers.get(botId) ?? []) viewer.socket.close()
      await letGo(botId)
      await closeSession(botId)
      const row = await db.selectFrom('agent').select('browser_profile_id').where('id', '=', botId).executeTakeFirst()
      if (row?.browser_profile_id) await browsers.deleteProfile?.(row.browser_profile_id)
      await removeBot()
    } finally {
      removing.delete(botId)
    }
  },

  activeSession(botId: string): BrowserSession | undefined {
    return sessions.get(botId)?.session
  },
}

async function ensureSession({ botId, org }: { botId: string; org: string }): Promise<Active> {
  if (removing.has(botId)) throw new HttpError(409, 'This bot is being deleted.')
  const existing = sessions.get(botId)
  if (existing?.closing) {
    await existing.closing
    return ensureSession({ botId, org })
  }
  if (existing) {
    touchSession(botId)
    return existing
  }
  const pending = opening.get(botId)
  if (pending) return pending
  const work = (async () => {
    const own = await computers.of(botId)
    if (own) {
      const hello = link.hello(own.id)
      if (hello && hello.setup < SETUP) throw new HttpError(409, 'Reconnect this computer from Settings to update its browser protection.')
      const { sessionId } = await agentd.browserOpen({ id: botId })
      const session: BrowserSession = { id: sessionId, cdpUrl: '', liveUrl: `/api/bots/${encodeURIComponent(botId)}/computer/view` }
      const active: Active = { session, org, remote: true }
      sessions.set(botId, active)
      announceLive(botId, active)
      touchSession(botId)
      return active
    }
    if (!browsers.available()) throw new HttpError(409, 'Browser isn\'t configured on this server.')
    if (config.cloud) await requireComputer()
    const row = await db.selectFrom('agent').select('browser_profile_id').where('id', '=', botId).executeTakeFirst()
    if (!row) throw new HttpError(404, 'This bot was deleted.')
    const session = await browsers.open({ botId, profileId: row?.browser_profile_id ?? undefined })
    if (session.profileId && session.profileId !== row?.browser_profile_id) {
      await db.updateTable('agent').set({ browser_profile_id: session.profileId }).where('id', '=', botId).execute()
    }
    const active: Active = { session, org, remote: false }
    sessions.set(botId, active)
    announceLive(botId, active)
    touchSession(botId)
    return active
  })().finally(() => opening.delete(botId))
  opening.set(botId, work)
  return work
}

function browserEnv(): NodeJS.ProcessEnv {
  const { PATH, HOME, TMPDIR, XDG_RUNTIME_DIR, AGENT_BROWSER_SOCKET_DIR } = process.env
  return { PATH, HOME, TMPDIR, XDG_RUNTIME_DIR, AGENT_BROWSER_SOCKET_DIR, AGENT_BROWSER_CONTENT_BOUNDARIES: '1', AGENT_BROWSER_NO_VERSION_CHECK: '1' }
}

function liveUrlFor({ active, control }: { active: Active; control: boolean }): string {
  if (active.remote) return `${active.session.liveUrl}?interactive=${control ? 'true' : 'false'}`
  return browsers.liveUrl({ session: active.session, control })
}

function hasActiveViewers(botId: string): boolean {
  for (const viewer of viewers.get(botId) ?? []) if (viewer.active) return true
  return false
}

function touchSession(botId: string): void {
  const active = sessions.get(botId)
  if (!active) return
  clearTimeout(active.idle)
  if (!hasActiveViewers(botId) && !holds.has(botId)) {
    active.idle = setTimeout(() => void closeSession(botId), SESSION_IDLE_MS)
  }
}

async function closeSession(botId: string): Promise<void> {
  const active = sessions.get(botId)
  if (!active) return
  if (active.closing) return active.closing
  clearTimeout(active.idle)
  active.closing = (async () => {
    if (active.remote) {
      await orgScope.run(active.org, () => agentd.browserClose({ id: botId, sessionId: active.session.id })).catch((err: unknown) => {
        log.warn({ event: 'browser.close_failed', agent: botId, error: messageOf(err) })
      })
    } else {
      void runFile(config.agentBrowser, ['--session', active.session.id, 'close'], { timeout: 5_000, env: browserEnv() }).catch(() => undefined)
      try {
        const { seconds, usd } = await browsers.close({ sessionId: active.session.id })
        if (usd > 0) await orgScope.run(active.org, async () => (await hosted())?.compute.charge({ botId, seconds, usd }))
      } catch (err) {
        log.warn({ event: 'browser.close_failed', agent: botId, error: messageOf(err) })
      }
    }
    sessions.delete(botId)
    broadcast(botId, { type: 'closed' })
  })()
  return active.closing
}

async function allowed({ req, botId }: { req: FastifyRequest; botId: string }) {
  if (!sameOrigin(req)) throw new HttpError(403, 'Only the OpenHut app can open a bot\'s computer.')
  const actor = await who(req)
  const row = await botService.requireUse({ actor, id: botId })
  if (!row.web_browser) throw new HttpError(409, `Turn on Browser for ${row.name} first.`)
  return { actor, row }
}

function keepAlive(socket: Socket): void {
  let alive = true
  const beat = setInterval(() => {
    if (!alive) return socket.terminate()
    alive = false
    socket.ping()
  }, BEAT_MS)
  socket.on('pong', () => { alive = true })
  socket.once('close', () => clearInterval(beat))
  socket.on('error', () => socket.close())
}

async function take({ botId, viewer, actor, name, org }: { botId: string; viewer: Viewer; actor: Caller; name: string; org: string }): Promise<void> {
  const known = holds.get(botId)
  if (known) clearTimeout(known.idle)
  const active = await ensureSession({ botId, org })
  holds.set(botId, { viewer, actor, name, org })
  idleHold({ botId, viewer })
  if (!known) emit({ name: 'browser.held', actor, target: { type: 'agent', id: botId, name } })
  announceHold(botId)
  announceLive(botId, active)
}

async function letGo(botId: string): Promise<void> {
  const known = holds.get(botId)
  if (!known) return
  clearTimeout(known.idle)
  holds.delete(botId)
  announceHold(botId)
  const active = sessions.get(botId)
  if (active) announceLive(botId, active)
  emit({ name: 'browser.released', actor: known.actor, target: { type: 'agent', id: botId, name: known.name } })
  touchSession(botId)
}

function idleHold({ botId, viewer }: { botId: string; viewer: Viewer }): void {
  const known = holds.get(botId)
  if (known?.viewer !== viewer) return
  clearTimeout(known.idle)
  known.idle = setTimeout(() => void orgScope.run(known.org, () => letGo(botId)), HOLD_IDLE_MS)
}

function announceHold(botId: string): void {
  for (const viewer of viewers.get(botId) ?? []) viewer.say(holdFor({ botId, viewer }))
}

function announceLive(botId: string, active: Active): void {
  const holder = holds.get(botId)?.viewer
  for (const viewer of viewers.get(botId) ?? []) {
    viewer.say({ type: 'live', url: liveUrlFor({ active, control: viewer === holder }) })
  }
}

function broadcast(botId: string, message: object): void {
  for (const viewer of viewers.get(botId) ?? []) viewer.say(message)
}

function holdFor({ botId, viewer }: { botId: string; viewer: Viewer }) {
  return { type: 'hold', held: holds.has(botId), mine: holds.get(botId)?.viewer === viewer }
}

function refuse({ socket, error }: { socket: Socket; error: unknown }): void {
  socket.close(4000 + (error instanceof HttpError ? error.status : 500), messageOf(error).slice(0, MAX_REASON))
}
