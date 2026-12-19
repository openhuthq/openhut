import type { SourcedThread } from '@/lib/places'

export type Target = Pick<SourcedThread, 'id' | 'agentId' | 'title'> & {
  waiting?: boolean
  progress?: { state: string } | null
  status?: string | null
  mark?: string | null
}
export type Change = { threads: Target[]; settled?: boolean; checkOnly?: boolean }
export type Outcome = { confirmed: SourcedThread[]; failed: SourcedThread[]; unknown: Target[] }

export function needsWarning(thread: Target) {
  return thread.progress?.state === 'needs_you' || thread.status === 'needs' || thread.mark === 'needs' || !!thread.waiting
}

type ReadOrWrite = (thread: Target) => Promise<SourcedThread>

const writing = new Map<string, { settled: boolean; saved: Promise<SourcedThread> }>()

async function save({ thread, settled, read, write, checkOnly }: { thread: Target; settled: boolean; read: ReadOrWrite; write: ReadOrWrite; checkOnly?: boolean }) {
  const previous = writing.get(thread.id)
  if (previous?.settled === settled && !checkOnly) return previous.saved
  const send = async () => {
    if (previous || checkOnly) {
      const current = await read(thread)
      if (checkOnly || current.archived === settled || (settled && needsWarning(current) && !needsWarning(thread))) return current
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

export async function changeThreads({ threads, settled = true, checkOnly, read, write }: Change & { read: ReadOrWrite; write: ReadOrWrite }): Promise<Outcome> {
  const unique = [...new Map(threads.map((thread) => [thread.id, thread])).values()]
  const results = await Promise.allSettled(unique.map((thread) => save({ thread, settled, read, write, checkOnly })))
  const outcome: Outcome = { confirmed: [], failed: [], unknown: [] }
  results.forEach((result, index) => {
    if (result.status === 'rejected' || result.value.id !== unique[index].id) outcome.unknown.push(unique[index])
    else if (result.value.archived === settled) outcome.confirmed.push(result.value)
    else outcome.failed.push(result.value)
  })
  return outcome
}

function targetOf(thread: Target): Target {
  return { id: thread.id, title: thread.title, agentId: thread.agentId, waiting: needsWarning(thread) }
}

type Failure = { total: number; operation: number; thread: Target; settled: boolean; unknown: boolean; bulk: boolean }

export type Recovery = {
  sequence: number
  batchId?: number
  pending?: string
  recent: Target[]
  batch: Target[]
  failures: Failure[]
}

export const EMPTY: Recovery = { sequence: 0, recent: [], batch: [], failures: [] }

export function failureGroups(failures: Failure[]) {
  const groups = new Map<string, Failure[]>()
  for (const item of failures) {
    const key = `${item.operation}-${item.unknown}`
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return [...groups.values()]
}

export function recover({ before, outcome, settled, bulk, retry, tracked }: {
  before: Recovery; outcome: Outcome; settled: boolean; bulk: boolean; retry?: number; tracked: boolean
}): Recovery {
  const operation = retry ?? before.sequence + 1
  const confirmed = outcome.confirmed.map(targetOf)
  const attempted = new Set([...confirmed, ...outcome.failed, ...outcome.unknown].map((thread) => thread.id))
  const total = before.failures.find((entry) => entry.operation === operation)?.total ?? attempted.size
  const keep = (thread: Target) => !attempted.has(thread.id)
  const moved = new Set(confirmed.map((thread) => thread.id))
  const recent = before.recent.filter((thread) => !moved.has(thread.id))
  const batch = before.batch.filter((thread) => !moved.has(thread.id))
  return {
    sequence: Math.max(operation, before.sequence),
    batchId: settled && bulk ? operation : before.batchId,
    recent: settled && !bulk ? [...confirmed, ...(tracked ? recent : [])] : recent,
    batch: settled && bulk ? [...confirmed, ...(operation === before.batchId ? batch : [])] : batch,
    failures: [
      ...outcome.failed.map((thread) => ({ total, operation, thread: targetOf(thread), settled, bulk, unknown: false })),
      ...outcome.unknown.map((thread) => ({ total, operation, thread: targetOf(thread), settled, bulk, unknown: true })),
      ...before.failures.filter(({ thread }) => keep(thread)),
    ],
  }
}

export function keepSettled<T>({ rows, idOf, last, settled }: { rows: T[]; idOf: (row: T) => string; last: Map<string, { row: T; at: number }>; settled: Set<string> }): T[] {
  const live = new Set(rows.map(idOf))
  const shown = [...rows]
  for (const { row, at } of [...last.values()].sort((a, b) => a.at - b.at)) if (settled.has(idOf(row)) && !live.has(idOf(row))) shown.splice(at, 0, row)
  return shown
}
