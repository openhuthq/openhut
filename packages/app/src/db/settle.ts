import type { Delegation } from '@openhut/common/threads/delegation.ts'
import type { SourcedThread } from '@/lib/places'

export type Target = Pick<SourcedThread, 'id' | 'agentId' | 'title'> & {
  lead?: string
  to?: Delegation['to']
  expires?: number
  activeWork?: boolean
  activeTurn?: string | null
  turns?: readonly unknown[]
  waiting?: boolean
  progress?: { state: string } | null
  status?: string | null
  mark?: string | null
}
export type Change = { threads: Target[]; settled?: boolean; checkOnly?: boolean }
export type Outcome = { confirmed: SourcedThread[]; failed: SourcedThread[]; unknown: Target[] }

export function running(thread: Target, busy = false) {
  return busy || !!thread.activeWork || !!thread.activeTurn || !!thread.turns?.length || thread.status === 'working' || thread.mark === 'working' || thread.progress?.state === 'working'
}

// Membership makes a thread visible. Only its owning bot can settle it in a bot-scoped list.
export function settlementTarget(thread: Target, botId?: string) {
  return thread.id !== thread.agentId && (botId === undefined || thread.agentId === botId)
    && (thread.lead === undefined || thread.lead === thread.agentId) && thread.to === undefined
}

export type ReadOrWrite = (thread: Target) => Promise<SourcedThread>

export type Writes = Map<string, { settled: boolean; saved: Promise<SourcedThread> }>
const standalone: Writes = new Map()

async function save(writing: Writes, { thread, settled, read, write, checkOnly }: { thread: Target; settled: boolean; read: ReadOrWrite; write: ReadOrWrite; checkOnly?: boolean }) {
  const previous = writing.get(thread.id)
  if (previous?.settled === settled && !checkOnly) return previous.saved
  const send = async () => {
    if (previous || checkOnly) {
      const current = await read(thread)
      if (checkOnly || current.archived === settled || (settled && running(current))) return current
    }
    try {
      return await write(thread)
    } catch {
      return read(thread)
    }
  }
  const saved = previous ? previous.saved.then(send, send) : send()
  if (!checkOnly) writing.set(thread.id, { settled, saved })
  try {
    return await saved
  } finally {
    if (writing.get(thread.id)?.saved === saved) writing.delete(thread.id)
  }
}

export async function changeThreads({ threads, settled = true, checkOnly, read, write, writing = standalone }: Change & { writing?: Writes; read: ReadOrWrite; write: ReadOrWrite }): Promise<Outcome> {
  const unique = [...new Map(threads.map((thread) => [thread.id, thread])).values()]
  const results = await Promise.allSettled(unique.map((thread) => save(writing, { thread, settled, read, write, checkOnly })))
  const outcome: Outcome = { confirmed: [], failed: [], unknown: [] }
  results.forEach((result, index) => {
    if (result.status === 'rejected' || result.value.id !== unique[index].id) outcome.unknown.push(unique[index])
    else if (result.value.archived === settled) outcome.confirmed.push(result.value)
    else outcome.failed.push(result.value)
  })
  return outcome
}

function targetOf(thread: Target): Target {
  return { id: thread.id, title: thread.title, agentId: thread.agentId }
}

export type Failure = { scope?: string; absent?: boolean; total: number; operation: number; thread: Target; settled: boolean; unknown: boolean; bulk: boolean }

export type Recovery = {
  sequence: number
  batchId?: number
  pending?: string
  settling?: string[]
  recent: Target[]
  batch: Target[]
  failures: Failure[]
}

export const EMPTY: Recovery = { sequence: 0, recent: [], batch: [], failures: [] }

export function recover({ before, outcome, settled, bulk, retry }: {
  before: Recovery; outcome: Outcome; settled: boolean; bulk: boolean; retry?: number; tracked: boolean
}): Recovery {
  const operation = retry ?? before.sequence + 1
  const confirmed = outcome.confirmed.map(targetOf)
  const attempted = new Set([...confirmed, ...outcome.failed, ...outcome.unknown].map((thread) => thread.id))
  const total = before.failures.find((entry) => entry.operation === operation)?.total ?? attempted.size
  const keep = (thread: Target) => !attempted.has(thread.id)
  const moved = new Set(confirmed.map((thread) => thread.id))
  const now = Date.now()
  const recent = before.recent.filter(thread => !moved.has(thread.id) && (thread.expires ?? Infinity) > now)
  const batch = before.batch.filter((thread) => !moved.has(thread.id))
  return {
    sequence: Math.max(operation, before.sequence),
    batchId: settled && bulk ? operation : before.batchId,
    recent: settled && !bulk ? [...confirmed.map(thread => ({ ...thread, expires: now + SETTLED_MS })), ...recent] : recent,
    batch: settled && bulk ? [...confirmed, ...(operation === before.batchId ? batch : [])] : batch,
    failures: [
      ...outcome.failed.map((thread) => ({ total, operation, thread: targetOf(thread), settled, bulk, unknown: false })),
      ...outcome.unknown.map((thread) => ({ total, operation, thread: targetOf(thread), settled, bulk, unknown: true })),
      ...before.failures.filter(({ thread }) => keep(thread)),
    ],
  }
}

export const SETTLED_MS = 2500
