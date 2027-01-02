import { LIVE_TYPING_MS, type BotLive, type LiveDown, type LivePerson, type LiveThreadBoard } from '@openhut/common/live.ts'
import type { StepUse } from '@openhut/common/threads/thread.ts'

export type Viewer = { person: Omit<LivePerson, 'state'>; send: (message: LiveDown) => void }
export type LiveTurnHandle = { thinking: () => void; between: () => void; replying: () => void; step: (label: string, use?: StepUse) => void; restart: (at: number) => void; end: () => void }

const IDLE: BotLive = { state: 'idle' }
const rooms = new Map<string, Map<object, Viewer>>()
const typists = new Map<string, Map<string, NodeJS.Timeout>>()
const bots = new Map<string, Map<string, BotLive>>()
const turns = new Map<string, string>()
const owners = new Map<string, string>()
const tasks = new Map<string, string>()
const watchers: (() => void)[] = []

export const liveThreads = {
  join({ thread, botId, key, viewer }: { thread: string; botId: string; key: object; viewer: Viewer }): void {
    owners.set(thread, botId)
    const room = rooms.get(thread) ?? new Map<object, Viewer>()
    rooms.set(thread, room)
    room.set(key, viewer)
    presence(thread)
  },

  leave({ thread, key }: { thread: string; key: object }): void {
    const room = rooms.get(thread)
    const viewer = room?.get(key)
    if (!room || !viewer) return
    room.delete(key)
    if (![...room.values()].some((each) => each.person.id === viewer.person.id)) stopTyping({ thread, person: viewer.person.id })
    if (!room.size) rooms.delete(thread)
    presence(thread)
    forget(thread)
  },

  drop(key: object): void {
    for (const [thread, room] of rooms) if (room.has(key)) liveThreads.leave({ thread, key })
  },

  typing({ thread, key, on }: { thread: string; key: object; on: boolean }): void {
    const person = rooms.get(thread)?.get(key)?.person.id
    if (!person) return
    const typing = typists.get(thread) ?? new Map<string, NodeJS.Timeout>()
    const was = typing.has(person)
    clearTimeout(typing.get(person))
    typing.delete(person)
    if (on) {
      typing.set(person, setTimeout(() => {
        stopTyping({ thread, person })
        presence(thread)
        changed()
      }, LIVE_TYPING_MS).unref())
      typists.set(thread, typing)
    }
    if (!typing.size) typists.delete(thread)
    if (was !== on) {
      presence(thread)
      changed()
    }
  },

  task({ thread, botId, taskId }: { thread: string; botId: string; taskId: string }) {
    const key = `${thread}\n${botId}`
    if (!turns.has(key)) return
    tasks.set(key, taskId)
    changed()
  },

  turn({ thread, botId, turnId, answering, work }: { thread: string; botId: string; turnId: string; answering: string[]; work?: string }): LiveTurnHandle {
    const key = `${thread}\n${botId}`
    tasks.delete(key)
    turns.set(key, turnId)
    const mine = () => turns.get(key) === turnId
    const setBot = (bot: BotLive) => {
      const running = bots.get(thread) ?? new Map<string, BotLive>()
      const now = running.get(botId)
      if (!mine() || (now?.state === bot.state && now.step === bot.step && now.startedAt === bot.startedAt && JSON.stringify(now.use) === JSON.stringify(bot.use))) return
      running.delete(botId)
      running.set(botId, bot)
      bots.set(thread, running)
      presence(thread)
      changed()
    }
    const base = { turnId, agentId: botId, startedAt: new Date().toISOString(), ...work && { work }, ...answering.length && { answering } }
    setBot({ state: 'starting', ...base })
    return {
      thinking: () => { if (bots.get(thread)?.get(botId)?.state === 'starting') setBot({ state: 'thinking', ...base }) },
      replying: () => setBot({ state: 'replying', ...base }),
      step: (label, use) => setBot({ state: 'working', step: label, ...use && { use }, ...base }),
      between: () => setBot({ state: 'thinking', ...base }),
      // What it did so far stays in a reply of its own, so its clock starts again.
      restart: (at) => {
        base.startedAt = new Date(at).toISOString()
        setBot({ ...bots.get(thread)?.get(botId) ?? { state: 'thinking' }, ...base })
      },
      end: () => {
        if (!mine()) return
        tasks.delete(key)
        turns.delete(key)
        bots.get(thread)?.delete(botId)
        if (!bots.get(thread)?.size) bots.delete(thread)
        presence(thread)
        forget(thread)
        changed()
      },
    }
  },

  board(): Map<string, { threads: LiveThreadBoard[] }> {
    const board = new Map<string, { threads: LiveThreadBoard[] }>()
    const of = (botId: string) => {
      const found = board.get(botId) ?? { threads: [] }
      board.set(botId, found)
      return found
    }
    for (const [thread, running] of bots) for (const [botId, bot] of running) of(botId).threads.push({ id: thread, ...tasks.has(`${thread}\n${botId}`) && { taskId: tasks.get(`${thread}\n${botId}`) }, agent: bot, typing: botId === owners.get(thread) ? typingPeople(thread) : [] })
    for (const [thread, botId] of owners) {
      const typing = typingPeople(thread)
      if (typing.length && !bots.get(thread)?.has(botId)) of(botId).threads.push({ id: thread, agent: IDLE, typing })
    }
    return board
  },


  watch(listener: () => void): void {
    watchers.push(listener)
  }
}

function typingPeople(thread: string): Omit<LivePerson, 'state'>[] {
  const typing = typists.get(thread)
  if (!typing) return []
  const people = new Map<string, Omit<LivePerson, 'state'>>()
  for (const { person } of rooms.get(thread)?.values() ?? []) if (typing.has(person.id)) people.set(person.id, person)
  return [...people.values()]
}

function forget(thread: string): void {
  if (!rooms.has(thread) && !bots.has(thread)) owners.delete(thread)
}

function changed(): void {
  for (const listener of watchers) listener()
}

function stopTyping({ thread, person }: { thread: string; person: string }): void {
  const typing = typists.get(thread)
  clearTimeout(typing?.get(person))
  typing?.delete(person)
  if (typing && !typing.size) typists.delete(thread)
}

function presence(thread: string): void {
  const room = rooms.get(thread)
  if (!room) return
  const typing = typists.get(thread)
  const people = new Map<string, LivePerson>()
  for (const { person } of room.values()) people.set(person.id, { ...person, state: typing?.has(person.id) ? 'typing' : 'viewing' })
  broadcast({ thread, message: { type: 'presence', thread, people: [...people.values()], agent: [...bots.get(thread)?.values() ?? []].at(-1) ?? IDLE } })
}

function broadcast({ thread, message }: { thread: string; message: LiveDown }): void {
  for (const viewer of rooms.get(thread)?.values() ?? []) viewer.send(message)
}
