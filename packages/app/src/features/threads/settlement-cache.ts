import type { QueryClient } from '@tanstack/react-query'
import type { Delegation } from '@openhut/common/threads/delegation.ts'
import type { SourcedThread } from '@/lib/places'
import { LISTED_THREADS_KEY, THREADS_KEY, THREAD_RECOVERY_KEY, listedThreadsKey, threadKey } from '../../lib/query-keys.ts'
import { changeThreads, EMPTY, recover, SETTLED_MS, type Change, type Failure, type Outcome, type ReadOrWrite, type Recovery, type Writes } from './settle.ts'

export const PROBLEMS = ['settlement-problems']
export const recoveryKey = (scope: string) => [...THREAD_RECOVERY_KEY, scope]
export type Action = Change & { bulk?: boolean; retry?: number }

function coordinator(client: QueryClient) {
  const latest = new Map<string, symbol>()
  const checking = new Set<string>()
  const reads = new WeakMap<object, number>()
  let order = 0
  const started = new Map<string, number>()
  // Only successful server reads can resolve uncertainty. Missing rows in a
  // filtered list prove nothing. Manual optimistic updates are not evidence.
  client.getQueryCache().subscribe(event => {
    if (event.type !== 'updated') return
    if (event.action.type === 'fetch') reads.set(event.query, ++order)
    if (event.action.type !== 'success' || event.action.manual) return
    const [root, kind, source] = event.query.queryKey
    if (root !== THREADS_KEY[0] || !(kind === undefined || kind === 'thread' || (kind === 'listed' && source !== 'delegations'))) return
    const data = event.query.state.data
    const rows: SourcedThread[] = Array.isArray(data) ? data : [data]
    for (const row of rows) {
      if (row && checking.has(row.id) && (reads.get(event.query) ?? 0) > (started.get(row.id) ?? Infinity)) {
        latest.delete(row.id)
        checking.delete(row.id)
        started.delete(row.id)
      }
    }
    const observed = new Map(rows.filter(row => row && typeof row.archived === 'boolean' && !latest.has(row.id)).map(row => [row.id, row]))
    const reopened = new Set<string>()
    const resolved = (client.getQueryData<Failure[]>(PROBLEMS) ?? []).flatMap(item => {
      const row = observed.get(item.thread.id)
      if (!row || (!item.unknown && row.archived !== item.settled)) return []
      // A refresh can be the first acknowledgement of a lost write.
      if (item.settled && row.archived && item.scope) {
        const key = recoveryKey(item.scope)
        const before = client.getQueryData<Recovery>(key) ?? EMPTY
        if (!item.bulk || before.batchId === item.operation) {
          const outcome = { confirmed: [row], failed: [], unknown: [] }
          const next = recover({ before, outcome, settled: true, bulk: item.bulk, retry: item.operation, tracked: false })
          client.setQueryData(key, { ...before, recent: next.recent, batch: next.batch })
          if (!item.bulk) pruneLater(client, key)
        }
      }
      if (!item.settled && !row.archived) reopened.add(row.id)
      return [row]
    })
    if (resolved.length) publish(client, resolved, reopened)
    reconcile(client, observed)
  })
  client.setQueryDefaults(PROBLEMS, { gcTime: Infinity })
  const writes: Writes = new Map()
  return { latest, writes, sequence: 0, checking, started, begin: () => ++order }
}

const clients = new WeakMap<QueryClient, ReturnType<typeof coordinator>>()

function reconcile(client: QueryClient, observed: Map<string, SourcedThread>) {
  if (!observed.size) return
  client.setQueryData<Failure[]>(PROBLEMS, failures => failures?.flatMap(item => {
    const current = observed.get(item.thread.id)
    if (!current) return [item]
    if (current.archived === item.settled) return []
    return [{ ...item, unknown: false }]
  }))
  client.setQueriesData<Recovery>({ queryKey: THREAD_RECOVERY_KEY }, state => {
    if (!state) return
    const keep = ({ id }: { id: string }) => observed.get(id)?.archived !== false
    return { ...state, recent: state.recent.filter(keep), batch: state.batch.filter(keep) }
  })
}

function pruneLater(client: QueryClient, key: string[]) {
  setTimeout(() => {
    client.setQueryData<Recovery>(key, state => state && { ...state, recent: state.recent.filter(row => (row.expires ?? 0) > Date.now()) })
  }, SETTLED_MS)
}

function publish(client: QueryClient, known: SourcedThread[], reopened: Set<string>) {
  const byId = new Map(known.map(thread => [thread.id, thread]))
  for (const thread of known) {
    client.setQueryData<SourcedThread>(threadKey(thread.id), shown => shown && { ...shown, ...thread })
  }
  const current = (thread: SourcedThread) => byId.get(thread.id) ?? thread
  client.setQueryData<SourcedThread[]>(THREADS_KEY, list => list?.map(current).filter(thread => !thread.archived))
  for (const mine of [false, true]) for (const archived of [false, true]) {
    client.setQueryData<SourcedThread[]>(listedThreadsKey({ mine, archived }), list => {
      if (!list) return
      const rows = list.map(current).filter(thread => thread.archived === archived)
      if (mine) return rows
      const present = new Set(rows.map(thread => thread.id))
      return [...known.filter(thread => thread.archived === archived && (archived || reopened.has(thread.id)) && !present.has(thread.id)), ...rows]
    })
  }
  client.setQueriesData<Delegation[]>({ queryKey: [...LISTED_THREADS_KEY, 'delegations'] }, list => list?.filter(row => !byId.get(row.id)?.archived))
}

// The token outlives network completion, including the wait for slower siblings.
// Publish all caches and recovery synchronously before releasing any winning ID.
export async function commitSettlement(client: QueryClient, scope: string, action: Action, io: { read: ReadOrWrite; write: ReadOrWrite }) {
  const owner = clients.get(client) ?? coordinator(client)
  clients.set(client, owner)
  const { settled = true, bulk = false, retry, checkOnly } = action
  const key = recoveryKey(scope)
  const token = Symbol()
  const previous = client.getQueryData<Failure[]>(PROBLEMS) ?? []
  const threads = action.threads.filter(thread => {
    const issue = previous.find(item => item.thread.id === thread.id)
    if (retry !== undefined && issue?.operation !== retry) return false
    return !issue?.unknown || (checkOnly && issue.settled === settled)
  })
  for (const { id } of threads) {
    owner.latest.set(id, token)
    owner.started.set(id, owner.begin())
    if (checkOnly && !owner.writes.has(id)) owner.checking.add(id)
    else owner.checking.delete(id)
  }
  // Superseding a slow batch also removes its old in-place "Saving" row.
  const ids = new Set(threads.map(row => row.id))
  client.setQueriesData<Recovery>({ queryKey: THREAD_RECOVERY_KEY, predicate: query => query.queryKey[1] !== scope },
    state => state?.settling ? { ...state, settling: state.settling.filter(id => !ids.has(id)) } : state)
  const result = await changeThreads({ ...action, threads, ...io, writing: owner.writes })
  const wins = ({ id }: { id: string }) => owner.latest.get(id) === token
  const outcome: Outcome = { confirmed: result.confirmed.filter(wins), failed: result.failed.filter(wins), unknown: result.unknown.filter(wins) }
  const current = threads.filter(wins)
  const clear = () => client.setQueryData<Recovery>(key, state => state && { ...state, pending: undefined, settling: undefined })
  if (!current.length) {
    clear()
    return outcome
  }
  // Cancel reads begun before this decision, including an outstanding detail
  // refresh. React Query cancels its retryer synchronously before refetch.
  void client.cancelQueries({ queryKey: THREADS_KEY, exact: true })
  void client.cancelQueries({ queryKey: LISTED_THREADS_KEY })
  for (const { id } of current) void client.cancelQueries({ queryKey: threadKey(id) })
  const known = [...outcome.confirmed, ...outcome.failed]
  publish(client, known, new Set(settled ? [] : outcome.confirmed.map(row => row.id)))
  reconcile(client, new Map(known.map(row => [row.id, row])))
  const failures = client.getQueryData<Failure[]>(PROBLEMS) ?? []
  const before = client.getQueryData<Recovery>(key) ?? EMPTY
  const operation = retry ?? ++owner.sequence
  const next = recover({ before: { ...before, failures }, outcome, settled, bulk, retry: operation, tracked: false })
  client.setQueryData(PROBLEMS, next.failures.map(item => {
    if (!wins(item.thread)) return item
    const original = previous.find(old => old.thread.id === item.thread.id && old.operation === retry)
    return { ...item, scope: original?.scope ?? scope }
  }))
  client.setQueryData(key, { ...next, failures: [] })
  if (settled && !bulk && outcome.confirmed.length) pruneLater(client, key)
  for (const { id } of current) {
    owner.latest.delete(id)
    owner.started.delete(id)
    owner.checking.delete(id)
  }
  void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
  void client.invalidateQueries({ queryKey: LISTED_THREADS_KEY })
  for (const { id } of current) void client.invalidateQueries({ queryKey: threadKey(id) })
  return outcome
}
