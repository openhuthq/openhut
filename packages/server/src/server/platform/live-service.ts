import type { WebSocket } from '@fastify/websocket'
import type { FastifyRequest } from 'fastify'
import * as z from 'zod/mini'
import { LIVE_BEAT_MS, LiveUp, type LiveBotBoard, type LiveBots, type LiveDown, type LiveEvent } from '@openhut/common/live.ts'
import { sentAt } from '@openhut/common/threads/days.ts'
import { isAdmin, who, type Caller } from '../team/identity.ts'
import { botService } from '../bots/bot-service.ts'
import { asks } from '../../core/asks.ts'
import { liveThreads, type Viewer } from '../threads/live.ts'
import { threadService } from '../threads/thread-service.ts'
import { db } from './db.ts'
import { listen, log, type AppEvent } from './events.ts'
import { orgScope } from './org-scope.ts'
import { HttpError, messageOf } from './http-error.ts'
import { roster } from '../team/people.ts'

const PUSHED = new Set(['credits', 'run', 'computer', 'agent', 'thread', 'channel', 'connection', 'grant', 'skill', 'memory', 'provider', 'admin', 'routine', 'ask', 'person', 'invite', 'webhook', 'template', 'team_app', 'artifact', 'agent_key', 'settings', 'github_app'])
const ADMIN_EVENTS = new Set(['invite', 'admin', 'computer', 'provider', 'settings', 'github_app'])
const BOT_EVENTS = new Set(['agent', 'thread', 'ask', 'channel', 'grant', 'skill', 'routine', 'webhook', 'run', 'artifact', 'agent_key'])
const MAX_BUFFERED = 1 << 20
const MAX_REASON = 120
const CANT_SEE = 'That chat doesn\'t exist, or you can\'t see it.'
const BOARD_MS = 250
const followers = new Map<WebSocket, Follower>()
let boarding: NodeJS.Timeout | undefined

export const liveService = {
  async follow({ socket, req }: { socket: WebSocket; req: FastifyRequest }): Promise<void> {
    let caller: Caller
    let person: Viewer['person']
    try {
      if (!sameOrigin(req)) throw new HttpError(403, 'Only the OpenHut app can follow this computer.')
      caller = await who(req)
      person = await personOf(caller)
    } catch (error) {
      return socket.close(4000 + (error instanceof HttpError ? error.status : 500), messageOf(error).slice(0, MAX_REASON))
    }
    if (socket.readyState !== socket.OPEN) return
    const org = orgScope.current()
    const follower: Follower = { answered: true, caller, inputAt: Date.now(), org, visible: await botService.visibleIds({ actor: caller }) }
    followers.set(socket, follower)
    const viewer: Viewer = { person, send: (message) => send({ socket, event: message }) }
    socket.on('message', (data) => {
      follower.answered = true
      const up = z.safeParse(LiveUp, parseJson(String(data))).data
      if (up) follower.inputAt = Date.now()
      if (up) void orgScope.run(org, () => onUp({ socket, caller, viewer, up }))
    })
    socket.on('close', (code) => {
      followers.delete(socket)
      liveThreads.drop(socket)
      log.info({ event: 'live.closed', code, followers: followers.size })
    })
    log.info({ event: 'live.opened', followers: followers.size })
    send({ socket, event: computerEvent('hello') })
    await pushBoards([socket])
  },

  followed(): boolean {
    return followers.size > 0
  },

  inputSince(at: number): boolean {
    return [...followers.values()].some((follower) => follower.inputAt >= at)
  },
}

async function onUp({ socket, caller, viewer, up }: { socket: WebSocket; caller: Caller; viewer: Viewer; up: LiveUp }): Promise<void> {
  if (up.type === 'leave') return liveThreads.leave({ thread: up.thread, key: socket })
  if (up.type === 'typing') return liveThreads.typing({ thread: up.thread, key: socket, on: up.on })
  const botId = await threadService.botIdOf(up.thread).then(async (id) => {
    await botService.requireVisible({ actor: caller, id })
    return id
  }).catch(() => undefined)
  if (!botId) return viewer.send({ type: 'error', thread: up.thread, message: CANT_SEE })
  if (socket.readyState === socket.OPEN) liveThreads.join({ thread: up.thread, botId, key: socket, viewer })
}

function boardSoon(): void {
  if (!followers.size) return
  boarding ??= setTimeout(() => {
    boarding = undefined
    for (const org of new Set([...followers.values()].map((follower) => follower.org))) {
      void orgScope.run(org, () => pushBoards([...followers].filter(([, follower]) => follower.org === org).map(([socket]) => socket)))
    }
  }, BOARD_MS).unref()
}

async function pushBoards(sockets: WebSocket[]): Promise<void> {
  try {
    const statuses = await botService.statuses()
    const board = liveThreads.board()
    for (const run of await db.selectFrom('delegation').select(['thread_id', 'lead_id', 'parent_id', 'reply_id', 'answered_at']).where('status', '=', 'working').execute()) {
      const found = board.get(run.lead_id) ?? { threads: [] }
      const startedAt = new Date(run.reply_id?.startsWith('msg_') ? sentAt(run.reply_id) : run.answered_at).toISOString()
      const current = found.threads.find(thread => thread.id === run.thread_id)
      if (current) {
        current.startedAt = startedAt
        current.taskId = run.parent_id
        if (current.agent.state === 'idle') current.agent = { state: 'working' }
      } else found.threads.push({ startedAt, id: run.thread_id, taskId: run.parent_id, agent: { state: 'working' }, typing: [] })
      board.set(run.lead_id, found)
    }
    const visible = new Map<string, Promise<Set<string>>>()
    const answerable = new Map<string, Promise<Set<string>>>()
    for (const socket of sockets) {
      const follower = followers.get(socket)
      if (!follower) continue
      const seen = visible.get(follower.caller.id) ?? botService.visibleIds({ actor: follower.caller })
      visible.set(follower.caller.id, seen)
      const asked = answerable.get(follower.caller.id) ?? asks.waitingBots({ actor: follower.caller })
      answerable.set(follower.caller.id, asked)
      const waiting = await asked
      const visibleSet = await seen
      follower.visible = visibleSet
      const bots: LiveBotBoard[] = [...visibleSet].filter((id) => statuses[id]).sort().map((id) => {
        const { threads = [] } = board.get(id) ?? {}
        const working = threads.some((thread) => thread.agent.state !== 'idle')
        return { id, waiting: waiting.has(id), activity: activityOf({ working, waiting: waiting.has(id) }), status: statuses[id].status, asleep: statuses[id].asleep, health: statuses[id].health, threads }
      })
      const line = JSON.stringify({ type: 'agents', agents: bots } satisfies LiveBots)
      if (line === follower.board) continue
      follower.board = line
      send({ socket, event: { type: 'agents', agents: bots } })
    }
  } catch (error) {
    log.warn({ event: 'live.board_failed', error: messageOf(error) })
  }
}

function activityOf({ working, waiting }: { working: boolean; waiting: boolean }): LiveBotBoard['activity'] {
  if (working) return 'working'
  return waiting ? 'waiting' : 'idle'
}

async function personOf(caller: Caller): Promise<Viewer['person']> {
  const row = await db.selectFrom(roster()).select('name').where('id', '=', caller.id).executeTakeFirst()
  return { id: caller.id, email: caller.email, name: row?.name || caller.email }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function sameOrigin(req: FastifyRequest): boolean {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.host
  } catch {
    return false
  }
}

liveThreads.watch(boardSoon)

listen(({ name, actor, target }: AppEvent) => {
  if (target?.type === 'agent' || target?.type === 'ask' || target?.type === 'grant' || target?.type === 'thread') boardSoon()
  if (!target || !PUSHED.has(target.type) || !followers.size) return
  const event: LiveEvent = { object: 'event', type: name, data: { object: target.type, id: target.id } }
  const org = orgScope.maybe()
  const botId = target.type === 'agent' ? target.id : typeof target.agentId === 'string' ? target.agentId : undefined
  for (const [socket, follower] of followers) {
    if (follower.org !== org) continue
    if (name === 'thread.seen' && follower.caller.id !== actor?.id) continue
    if (!mayHear({ follower, type: target.type, botId })) continue
    send({ socket, event })
  }
})

function mayHear({ follower, type, botId }: { follower: Follower; type: string; botId?: string }): boolean {
  if (isAdmin(follower.caller)) return true
  if (ADMIN_EVENTS.has(type)) return false
  if (BOT_EVENTS.has(type) && botId) return follower.visible.has(botId)
  return true
}

setInterval(() => {
  for (const [socket, follower] of followers) {
    if (!follower.answered) {
      socket.terminate()
      continue
    }
    follower.answered = false
    send({ socket, event: computerEvent('beat') })
  }
}, LIVE_BEAT_MS).unref()

function send({ socket, event }: { socket: WebSocket; event: LiveEvent | LiveDown }): void {
  if (socket.readyState !== socket.OPEN) return
  if (socket.bufferedAmount > MAX_BUFFERED) return socket.terminate()
  socket.send(JSON.stringify(event))
}

function computerEvent(type: 'hello' | 'beat'): LiveEvent {
  return { object: 'event', type, data: { object: 'computer', id: 'this' } }
}

type Follower = { answered: boolean; caller: Caller; inputAt: number; org: string; visible: Set<string>; board?: string }
