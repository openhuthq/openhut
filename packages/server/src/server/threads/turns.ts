import { readUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai'
import { withoutCut } from '@openhut/common/threads/reply.ts'
import { WAITING } from '@openhut/common/threads/reply.ts'
import { type BotTurn, type TurnStatus } from '@openhut/common/threads/thread.ts'
import { db } from '../platform/db.ts'
import { emit, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { config } from '../platform/config.ts'

const SAVE_MS = 1000
const DEADLINE_MS = 2 * 60 * 60_000 + 60_000
const GRACE_MS = 15_000
const KEPT_MS = 60_000
const POLL_MS = 20_000
const BATCH_MS = 100
const ABANDONED = 'This reply stopped responding, so OpenHut ended it. Ask again.'
const NO_COMPUTER = 'The bot’s computer restarted or was disconnected before this was finished. Ask again.'

type Listener = (chunk?: UIMessageChunk) => void
type Turn = { id: string; thread: string; agentId: string; chunks: UIMessageChunk[]; saved: number; saving: Promise<void>; ended: boolean; running: boolean; abort: AbortController; listeners: Set<Listener>; startedAt: string; began?: string; shown?: { id: string; at: string } }
export type TurnRun = { signal: AbortSignal; write: (chunk: UIMessageChunk) => void; show: (id: string) => void }
export type TurnRead = { chunks: UIMessageChunk[]; next: number; closed: boolean }
export type TurnEnd = { message: UIMessage; failed: boolean; hung?: boolean; reason?: string }

export const statusChunk = (text: string): UIMessageChunk => ({ type: 'data-status', data: { text } satisfies TurnStatus, transient: true })

const active = new Map<string, Turn[]>()
const lanes = new Map<string, Promise<void>>()
const finished = new Map<string, Turn>()
const waiters = new Map<string, Set<(id: string) => void>>()
const slots = { held: new Map<string, number>(), queue: [] as (() => void)[] }

export const backgroundOf = (thread: string): string => `${thread}.background`
const chatOf = (lane: string): string => lane.split('.')[0]!
const named = ({ thread, id }: { thread: string; id: string }): Turn | undefined =>
  [thread, backgroundOf(thread)].flatMap((lane) => active.get(lane) ?? []).find((turn) => turn.id === id || turn.shown?.id === id) ?? finished.get(id)

export const turns = {
  start({ id, thread, botId, run, save, deadlineMs = DEADLINE_MS, graceMs = GRACE_MS }: { id: string; thread: string; botId: string; run: (turn: TurnRun) => Promise<void>; save: (end: TurnEnd) => Promise<void>; deadlineMs?: number; graceMs?: number }): Promise<void> {
    const turn: Turn = { id, thread, agentId: botId, chunks: [], saved: 0, saving: Promise.resolve(), ended: false, running: false, abort: new AbortController(), listeners: new Set(), startedAt: new Date().toISOString() }
    active.set(thread, [...active.get(thread) ?? [], turn])
    const key = `${botId}:${thread}`
    if (lanes.has(key)) send({ turn, chunk: statusChunk(WAITING) })
    changed(turn)
    for (const resolve of waiters.get(thread) ?? []) resolve(id)
    waiters.delete(thread)
    const queued = db.insertInto('turn').values({ id, thread_id: thread, agent_id: botId }).execute()
      .catch((err: unknown) => log.warn({ event: 'turn.queue_failed', thread, error: messageOf(err) }))
    const before = lanes.get(key)
    const stopped = new Promise<void>((resolve) => turn.abort.signal.addEventListener('abort', () => resolve(), { once: true }))
    const done = Promise.all([queued, Promise.race([before, stopped])]).then(async () => {
      if (!free(botId) && !turn.abort.signal.aborted) send({ turn, chunk: statusChunk(WAITING) })
      await slot({ botId, signal: turn.abort.signal })
      return go({ turn, run, save, deadlineMs, graceMs }).finally(() => release(botId))
    })
    const lane = Promise.all([before, done.catch(() => undefined)]).then(() => undefined)
    lanes.set(key, lane)
    void lane.then(() => { if (lanes.get(key) === lane) lanes.delete(key) })
    return done
  },

  subscribe({ thread, id, signal }: { thread: string; id?: string; signal?: AbortSignal }): ReadableStream<UIMessageChunk> | null {
    const turn = id ? named({ thread, id }) : active.get(thread)?.[0]
    if (!turn) return null
    let listener: Listener | undefined
    return new ReadableStream<UIMessageChunk>({
      start(controller) {
        for (const chunk of turn.chunks) controller.enqueue(chunk)
        if (turn.ended) return controller.close()
        const each: Listener = (chunk) => {
          if (chunk) return controller.enqueue(chunk)
          turn.listeners.delete(each)
          controller.close()
        }
        listener = each
        turn.listeners.add(each)
        signal?.addEventListener('abort', () => turn.listeners.delete(each))
      },
      cancel() {
        if (listener) turn.listeners.delete(listener)
      },
    })
  },

  async read({ thread, id, offset, wait, signal }: { thread: string; id: string; offset: number; wait: boolean; signal?: AbortSignal }): Promise<TurnRead> {
    const turn = named({ thread, id })
    if (!turn) return { chunks: [], next: offset, closed: true }
    if (wait && offset >= turn.chunks.length && !turn.ended) await arrival({ turn, signal })
    const chunks = turn.chunks.slice(offset)
    return { chunks: latestData(chunks), next: offset + chunks.length, closed: turn.ended && offset + chunks.length >= turn.chunks.length }
  },

  next({ thread, ms = 5 * 60_000 }: { thread: string; ms?: number }): Promise<string | undefined> {
    return new Promise((resolve) => {
      const set = waiters.get(thread) ?? new Set<(id: string) => void>()
      waiters.set(thread, set)
      const timer = setTimeout(() => {
        set.delete(done)
        resolve(undefined)
      }, ms).unref()
      const done = (id: string) => {
        clearTimeout(timer)
        resolve(id)
      }
      set.add(done)
    })
  },

  busy: (botId: string): boolean => [...active.values()].flat().some((turn) => turn.agentId === botId),

  any: (): boolean => active.size > 0,

  current: (thread: string, botId?: string): string | null => active.get(thread)?.find((turn) => !botId || turn.agentId === botId)?.id ?? null,

  // Background work is written out of sight until it has words for the person. A reply that was there first ends first.
  showing(thread: string): { id: string; turn: BotTurn } | undefined {
    const turn = active.get(backgroundOf(thread))?.find((each) => each.shown)
    const own = active.get(thread)?.[0]
    if (!turn?.shown || (own && own.startedAt < turn.shown.at)) return undefined
    return { id: turn.shown.id, turn: { agentId: turn.agentId, state: 'running', startedAt: turn.began ?? turn.startedAt } }
  },

  states: (thread: string): BotTurn[] => (active.get(thread) ?? []).map((turn) => ({ agentId: turn.agentId, state: turn.running ? 'running' : 'queued', startedAt: turn.began ?? turn.startedAt })),

  stop(thread: string, botId?: string): void {
    const all = active.get(thread) ?? []
    for (const turn of all) if ((!botId || turn.agentId === botId) && all.find((each) => each.agentId === turn.agentId) === turn) turn.abort.abort()
  },

  stopBot(botId: string): void {
    for (const turn of [...active.values()].flat()) if (turn.agentId === botId && turn.running) turn.abort.abort(new HttpError(502, NO_COMPUTER))
  },

  async recover(save: (input: { thread: string; id: string; botId: string | null; message: UIMessage }) => Promise<void>): Promise<void> {
    const rows = await db.selectFrom('turn').select(['id', 'thread_id', 'agent_id']).orderBy('id').execute()
    const running = new Set([...active.values()].flat().map((turn) => turn.id))
    for (const row of rows.filter((each) => !running.has(each.id))) {
      const chunks = await db.selectFrom('turn_chunk').select('chunk').where('turn_id', '=', row.id).orderBy('seq').execute()
      try {
        await save({ thread: chatOf(row.thread_id), id: row.id, botId: row.agent_id, message: await fold({ id: row.id, chunks: chunks.map(each => each.chunk as UIMessageChunk) }) })
        await db.deleteFrom('turn').where('id', '=', row.id).execute()
      } catch (err) {
        log.warn({ event: 'turn.recover_failed', thread: row.thread_id, error: messageOf(err) })
      }
    }
  },
}

function latestData(chunks: UIMessageChunk[]): UIMessageChunk[] {
  const last = new Map<string, number>()
  chunks.forEach((chunk, index) => { if (chunk.type.startsWith('data-') && 'id' in chunk && chunk.id) last.set(`${chunk.type}:${chunk.id}`, index) })
  return chunks.filter((chunk, index) => !(chunk.type.startsWith('data-') && 'id' in chunk && chunk.id) || last.get(`${chunk.type}:${chunk.id}`) === index)
}

function arrival({ turn, signal }: { turn: Turn; signal?: AbortSignal }): Promise<void> {
  return new Promise((resolve) => {
    let timer = setTimeout(done, POLL_MS).unref()
    const heard: Listener = (chunk) => {
      turn.listeners.delete(heard)
      clearTimeout(timer)
      timer = setTimeout(done, chunk ? BATCH_MS : 0).unref()
    }
    function done() {
      turn.listeners.delete(heard)
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    turn.listeners.add(heard)
    signal?.addEventListener('abort', done, { once: true })
  })
}

function free(botId: string): boolean {
  return slots.held.has(botId) || slots.held.size < config.maxTurns
}

async function slot({ botId, signal }: { botId: string; signal: AbortSignal }): Promise<void> {
  while (!free(botId) && !signal.aborted) {
    await new Promise<void>((resolve) => {
      slots.queue.push(resolve)
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
  }
  slots.held.set(botId, (slots.held.get(botId) ?? 0) + 1)
}

function release(botId: string): void {
  const left = (slots.held.get(botId) ?? 1) - 1
  if (left) return void slots.held.set(botId, left)
  slots.held.delete(botId)
  for (const wake of slots.queue.splice(0)) wake()
}

async function go({ turn, run, save, deadlineMs, graceMs }: { turn: Turn; run: (turn: TurnRun) => Promise<void>; save: (end: TurnEnd) => Promise<void>; deadlineMs: number; graceMs: number }): Promise<void> {
  const timer = setInterval(() => { turn.saving = turn.saving.then(() => persist(turn)) }, SAVE_MS).unref()
  turn.running = true
  turn.began = new Date().toISOString()
  const deadline = setTimeout(() => turn.abort.abort(new HttpError(502, ABANDONED)), deadlineMs).unref()
  let failed = false
  let hung = false
  let reason: string | undefined
  let grace: NodeJS.Timeout | undefined
  const abandoned = new Promise<void>((resolve, reject) => turn.abort.signal.addEventListener('abort', () => {
    grace = setTimeout(() => {
      if (turn.abort.signal.reason instanceof HttpError) return reject(new Error(ABANDONED))
      hung = true
      resolve()
    }, graceMs).unref()
  }, { once: true }))
  abandoned.catch(() => undefined)
  if (turn.chunks.length) {
    send({ turn, chunk: statusChunk('') })
    changed(turn)
  }
  try {
    await Promise.race([run({ signal: turn.abort.signal, write: (chunk) => { if (!turn.ended) send({ turn, chunk }) }, show: (id) => show({ turn, id }) }), abandoned])
  } catch (err) {
    failed = true
    reason = messageOf(err)
    send({ turn, chunk: { type: 'error', errorText: reason } })
    throw err
  } finally {
    clearInterval(timer)
    clearTimeout(deadline)
    clearTimeout(grace)
    turn.running = false
    await end({ turn, save, failed, hung, reason })
  }
}

function show({ turn, id }: { turn: Turn; id: string }): void {
  turn.shown = { id, at: new Date().toISOString() }
  for (const chunk of turn.chunks) if (chunk.type === 'start') chunk.messageId = id
  changed(turn)
}

function send({ turn, chunk: given }: { turn: Turn; chunk: UIMessageChunk }): void {
  const chunk = structuredClone(given)
  turn.chunks.push(chunk)
  for (const listener of turn.listeners) listener(chunk)
}

async function end({ turn, save, ...ended }: { turn: Turn; save: (end: TurnEnd) => Promise<void> } & Omit<TurnEnd, 'message'>): Promise<void> {
  await turn.saving
  try {
    if (turn.chunks.length) await save({ message: await fold({ id: turn.id, chunks: turn.chunks }), ...ended })
    await db.deleteFrom('turn').where('id', '=', turn.id).execute().catch((err: unknown) => log.warn({ event: 'turn.clear_failed', thread: turn.thread, error: messageOf(err) }))
  } catch (err) {
    await persist(turn)
    log.warn({ event: 'turn.save_failed', thread: turn.thread, error: messageOf(err) })
    throw err
  } finally {
    close(turn)
  }
}

function close(turn: Turn) {
  turn.ended = true
  const ids = [turn.id, ...turn.shown ? [turn.shown.id] : []]
  for (const id of ids) finished.set(id, turn)
  setTimeout(() => ids.forEach((id) => finished.delete(id)), KEPT_MS).unref()
  const left = (active.get(turn.thread) ?? []).filter((each) => each !== turn)
  if (left.length) active.set(turn.thread, left)
  else active.delete(turn.thread)
  for (const listener of turn.listeners) listener()
  changed(turn)
}

async function persist(turn: Turn): Promise<void> {
  const from = turn.saved
  const chunks = turn.chunks.slice(from)
  if (!chunks.length) return
  try {
    await db.insertInto('turn_chunk').values(chunks.map((chunk, index) => ({ turn_id: turn.id, seq: from + index, chunk: JSON.stringify(chunk) })))
      .onConflict(c => c.doNothing()).execute()
    turn.saved = from + chunks.length
  } catch (err) {
    log.warn({ event: 'turn.persist_failed', thread: turn.thread, error: messageOf(err) })
  }
}

async function fold({ id, chunks }: { id: string; chunks: UIMessageChunk[] }): Promise<UIMessage> {
  let message: UIMessage = { id, role: 'assistant', parts: [] }
  const stream = ReadableStream.from(chunks.filter((chunk) => chunk.type !== 'error'))
  for await (const each of readUIMessageStream({ message, stream })) message = each
  return { ...message, id, parts: withoutCut(message.parts) }
}

function changed(turn: Turn): void {
  emit({ name: 'thread.updated', target: { type: 'thread', id: chatOf(turn.thread), agentId: turn.agentId } })
}
