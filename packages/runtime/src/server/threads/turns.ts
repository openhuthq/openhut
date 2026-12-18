import { readUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai'
import { WAITING, type AgentTurn, type TurnStatus } from '@openhut/common/threads/thread.ts'
import { db } from '../platform/db.ts'
import { emit, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { config } from '../platform/config.ts'

const SAVE_MS = 1000
const DEADLINE_MS = 2 * 60 * 60_000 + 60_000
const GRACE_MS = 15_000
const KEPT_MS = 60_000
const POLL_MS = 20_000
const BATCH_MS = 100
const ABANDONED = 'Stopped: this reply stopped responding, so OpenHut ended it. Ask again.'

type Listener = (chunk?: UIMessageChunk) => void
type Turn = { id: string; thread: string; agentId: string; chunks: UIMessageChunk[]; saved: number; saving: Promise<void>; ended: boolean; running: boolean; abort: AbortController; listeners: Set<Listener>; startedAt: string }
export type TurnRun = { signal: AbortSignal; write: (chunk: UIMessageChunk) => void }
export type TurnRead = { chunks: UIMessageChunk[]; next: number; closed: boolean }
export type TurnEnd = { message: UIMessage; failed: boolean }

export const statusChunk = (text: string): UIMessageChunk => ({ type: 'data-status', data: { text } satisfies TurnStatus, transient: true })

const active = new Map<string, Turn[]>()
const lanes = new Map<string, Promise<void>>()
const finished = new Map<string, Turn>()
const waiters = new Map<string, Set<(id: string) => void>>()
const slots = { held: new Map<string, number>(), queue: [] as (() => void)[] }

export const turns = {
  start({ id, thread, agentId, run, save, deadlineMs = DEADLINE_MS, graceMs = GRACE_MS }: { id: string; thread: string; agentId: string; run: (turn: TurnRun) => Promise<void>; save: (end: TurnEnd) => Promise<void>; deadlineMs?: number; graceMs?: number }): Promise<void> {
    const turn: Turn = { id, thread, agentId, chunks: [], saved: 0, saving: Promise.resolve(), ended: false, running: false, abort: new AbortController(), listeners: new Set(), startedAt: new Date().toISOString() }
    active.set(thread, [...active.get(thread) ?? [], turn])
    const key = `${agentId}:${thread}`
    if (lanes.has(key)) send({ turn, chunk: statusChunk(WAITING) })
    changed(turn)
    for (const resolve of waiters.get(thread) ?? []) resolve(id)
    waiters.delete(thread)
    const queued = db.insertInto('turn').values({ id, thread_id: thread, agent_id: agentId }).execute()
      .catch((err: unknown) => log.warn({ event: 'turn.queue_failed', thread, error: messageOf(err) }))
    const before = lanes.get(key)
    const stopped = new Promise<void>((resolve) => turn.abort.signal.addEventListener('abort', () => resolve(), { once: true }))
    const done = Promise.all([queued, Promise.race([before, stopped])]).then(async () => {
      if (!free(agentId) && !turn.abort.signal.aborted) send({ turn, chunk: statusChunk(WAITING) })
      await slot({ agentId, signal: turn.abort.signal })
      return go({ turn, run, save, deadlineMs, graceMs }).finally(() => release(agentId))
    })
    const lane = Promise.all([before, done.catch(() => undefined)]).then(() => undefined)
    lanes.set(key, lane)
    void lane.then(() => { if (lanes.get(key) === lane) lanes.delete(key) })
    return done
  },

  subscribe({ thread, id, signal }: { thread: string; id?: string; signal?: AbortSignal }): ReadableStream<UIMessageChunk> | null {
    const turn = id ? active.get(thread)?.find((each) => each.id === id) ?? finished.get(id) : active.get(thread)?.[0]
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
    const turn = active.get(thread)?.find((each) => each.id === id) ?? finished.get(id)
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

  busy: (agentId: string): boolean => [...active.values()].flat().some((turn) => turn.agentId === agentId),

  any: (): boolean => active.size > 0,

  current: (thread: string): string | null => active.get(thread)?.[0]?.id ?? null,

  states: (thread: string): AgentTurn[] => (active.get(thread) ?? []).map((turn) => ({ agentId: turn.agentId, state: turn.running ? 'running' : 'queued', startedAt: turn.startedAt })),

  stop(thread: string, agentId?: string): void {
    for (const turn of active.get(thread) ?? []) if (!agentId || turn.agentId === agentId) turn.abort.abort()
  },

  stopAgent(agentId: string): void {
    for (const turn of [...active.values()].flat()) if (turn.agentId === agentId && turn.running) turn.abort.abort()
  },

  async recover(save: (input: { thread: string; id: string; agentId: string | null; message: UIMessage }) => Promise<void>): Promise<void> {
    const rows = await db.selectFrom('turn').select(['id', 'thread_id', 'agent_id']).orderBy('id').execute()
    const running = new Set([...active.values()].flat().map((turn) => turn.id))
    for (const row of rows.filter((each) => !running.has(each.id))) {
      const chunks = await db.selectFrom('turn_chunk').select('chunk').where('turn_id', '=', row.id).orderBy('seq').execute()
      await save({ thread: row.thread_id, id: row.id, agentId: row.agent_id, message: await fold({ id: row.id, chunks: chunks.map((each) => each.chunk as UIMessageChunk) }) })
        .catch((err: unknown) => log.warn({ event: 'turn.recover_failed', thread: row.thread_id, error: messageOf(err) }))
      await db.deleteFrom('turn').where('id', '=', row.id).execute()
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

function free(agentId: string): boolean {
  return slots.held.has(agentId) || slots.held.size < config.maxTurns
}

async function slot({ agentId, signal }: { agentId: string; signal: AbortSignal }): Promise<void> {
  while (!free(agentId) && !signal.aborted) {
    await new Promise<void>((resolve) => {
      slots.queue.push(resolve)
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
  }
  slots.held.set(agentId, (slots.held.get(agentId) ?? 0) + 1)
}

function release(agentId: string): void {
  const left = (slots.held.get(agentId) ?? 1) - 1
  if (left) return void slots.held.set(agentId, left)
  slots.held.delete(agentId)
  for (const wake of slots.queue.splice(0)) wake()
}

async function go({ turn, run, save, deadlineMs, graceMs }: { turn: Turn; run: (turn: TurnRun) => Promise<void>; save: (end: TurnEnd) => Promise<void>; deadlineMs: number; graceMs: number }): Promise<void> {
  const timer = setInterval(() => { turn.saving = turn.saving.then(() => persist(turn)) }, SAVE_MS).unref()
  turn.running = true
  const deadline = setTimeout(() => turn.abort.abort(), deadlineMs).unref()
  let failed = false
  let grace: NodeJS.Timeout | undefined
  const abandoned = new Promise<never>((_, reject) => turn.abort.signal.addEventListener('abort', () => {
    grace = setTimeout(() => reject(new Error(ABANDONED)), graceMs).unref()
  }, { once: true }))
  abandoned.catch(() => undefined)
  if (turn.chunks.length) send({ turn, chunk: statusChunk('') })
  try {
    await Promise.race([run({ signal: turn.abort.signal, write: (chunk) => { if (!turn.ended) send({ turn, chunk }) } }), abandoned])
  } catch (err) {
    failed = true
    send({ turn, chunk: { type: 'error', errorText: messageOf(err) } })
    throw err
  } finally {
    clearInterval(timer)
    clearTimeout(deadline)
    clearTimeout(grace)
    turn.running = false
    await end({ turn, save, failed })
  }
}

function send({ turn, chunk: given }: { turn: Turn; chunk: UIMessageChunk }): void {
  const chunk = structuredClone(given)
  turn.chunks.push(chunk)
  for (const listener of turn.listeners) listener(chunk)
}

async function end({ turn, save, failed }: { turn: Turn; save: (end: TurnEnd) => Promise<void>; failed: boolean }): Promise<void> {
  await turn.saving
  try {
    if (turn.chunks.length) await save({ message: await fold({ id: turn.id, chunks: turn.chunks }), failed })
  } catch (err) {
    log.warn({ event: 'turn.save_failed', thread: turn.thread, error: messageOf(err) })
  }
  await db.deleteFrom('turn').where('id', '=', turn.id).execute().catch((err: unknown) => log.warn({ event: 'turn.clear_failed', thread: turn.thread, error: messageOf(err) }))
  turn.ended = true
  finished.set(turn.id, turn)
  setTimeout(() => finished.delete(turn.id), KEPT_MS).unref()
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
  turn.saved = turn.chunks.length
  await db.insertInto('turn_chunk').values(chunks.map((chunk, index) => ({ turn_id: turn.id, seq: from + index, chunk: JSON.stringify(chunk) }))).execute()
    .catch((err: unknown) => log.warn({ event: 'turn.persist_failed', thread: turn.thread, error: messageOf(err) }))
}

async function fold({ id, chunks }: { id: string; chunks: UIMessageChunk[] }): Promise<UIMessage> {
  let message: UIMessage = { id, role: 'assistant', parts: [] }
  const stream = ReadableStream.from(chunks.filter((chunk) => chunk.type !== 'error'))
  for await (const each of readUIMessageStream({ message, stream })) message = each
  return { ...message, id }
}

function changed(turn: Turn): void {
  emit({ name: 'thread.updated', target: { type: 'thread', id: turn.thread, agentId: turn.agentId } })
}
