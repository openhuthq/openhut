import { useMemo } from 'react'
import { useMutation, useMutationState, useQuery, type Mutation, type UseQueryOptions } from '@tanstack/react-query'
import { client } from './client.ts'

type Change<Row> = { id: string; patch: Partial<Row> | ((row: Row) => Partial<Row>) | null }
type To<Row> = (input: unknown) => Change<Row>
type Options<Row> = Pick<UseQueryOptions<Row[]>, 'enabled' | 'placeholderData' | 'refetchInterval' | 'refetchOnMount'>

export function defineStore<Row extends { id: string }>({ name, load, one, part = () => 'all', order }: {
  name: string
  load: (part: string) => Promise<Row[]>
  one?: (id: string) => Promise<Row>
  part?: (row: Row) => string | string[]
  order?: (a: Row, b: Row) => number
}) {
  const all = { queryKey: [name] }
  const pending = { mutationKey: [name], status: 'pending' } as const
  const query = (at: string) => ({ queryKey: [name, at], queryFn: () => load(at) })
  const rowsOf = (at: string) => client.getQueryData<Row[]>([name, at])
  const isIn = (row: Row, at: string) => [part(row)].flat().includes(at)
  const sorted = (rows: Row[]) => order ? [...rows].sort(order) : rows
  const changeOf = ({ meta, state }: Mutation<unknown, Error, unknown, unknown>) => (meta?.to as To<Row> | undefined)?.(state.variables)
  const find = (id: string) => client.getQueriesData<Row[]>(all).flatMap(([, rows]) => rows ?? []).find((row) => row.id === id)

  const place = ({ rows, at, next }: { rows: Row[]; at: string; next: Map<string, Row | null> }) => {
    const kept = rows.flatMap((row) => next.get(row.id) === undefined ? next.has(row.id) ? [] : [row] : next.get(row.id) ?? []).filter((row) => isIn(row, at))
    const here = new Set(rows.map((row) => row.id))
    const added = [...next.values()].filter((row) => row !== null && !here.has(row.id) && isIn(row, at)) as Row[]
    return sorted([...kept, ...added])
  }

  const patched = ({ row, patch }: { row: Row | undefined; patch: Change<Row>['patch'] }): Row | null | undefined => {
    if (!patch) return null
    if (typeof patch === 'function') return row && { ...row, ...patch(row) }
    return row || patch.id ? { ...row, ...patch } as Row : undefined
  }

  const show = (at: string, changes: (Change<Row> | undefined)[]) => {
    const rows = rowsOf(at)
    const next = new Map<string, Row | null>()
    for (const change of changes) {
      const row = change && patched({ row: next.get(change.id) ?? find(change.id), patch: change.patch })
      if (change && row !== undefined) next.set(change.id, row)
    }
    return rows && next.size ? place({ rows, at, next }) : rows
  }

  const write = (id: string, row: Row | null) => {
    for (const [queryKey, rows] of client.getQueriesData<Row[]>(all)) {
      const at = String(queryKey[1])
      if (rows && (rows.some((each) => each.id === id) || (row && isIn(row, at)))) client.setQueryData(queryKey, place({ rows, at, next: new Map([[id, row]]) }))
    }
  }

  const turns = new Map<string, number>()
  const saving = new Map<string, Promise<unknown>>()

  const put = async (id: string, row: Row | null) => {
    turns.set(id, (turns.get(id) ?? 0) + 1)
    const late = client.isFetching(all) > 0
    if (late) await client.cancelQueries(all)
    write(id, row)
    if (late) void client.invalidateQueries(all)
  }

  const inOrder = <T,>(id: string, send: () => Promise<T>): Promise<T> => {
    const before = saving.get(id)
    const sent = before ? before.then(send, send) : send()
    const done = () => { if (saving.get(id) === sent) saving.delete(id) }
    saving.set(id, sent)
    sent.then(done, done)
    return sent
  }

  const changing = <Input, Answer extends Row | null | void>({ to, send, after, onError }: { to?: (input: Input) => Change<Row>; send: (input: Input) => Promise<Answer>; after?: (answer: Answer, input: Input) => unknown; onError?: () => void }) => ({
    mutationKey: [name],
    meta: { to: to as To<Row> | undefined },
    mutationFn: (input: Input) => to ? inOrder(to(input).id, () => send(input)) : send(input),
    onSuccess: async (answer: Answer, input: Input) => {
      const id = answer?.id ?? to?.(input).id
      if (id && answer !== undefined) await put(id, answer as Row | null)
      await after?.(answer, input)
    },
    onError,
  })

  return {
    use: (at = 'all', options: Options<Row> = {}) => {
      const found = useQuery({ ...query(at), ...options }, client)
      const changes = useMutationState({ filters: pending, select: changeOf }, client)
      const { data } = found
      const shown = useMemo(() => found.isPlaceholderData ? data : data && show(at, changes), [data, changes, at, found.isPlaceholderData])
      return { ...found, data: shown }
    },
    useShown: (row: Row | undefined) => {
      const changes = useMutationState({ filters: pending, select: changeOf }, client)
      return useMemo(() => changes.reduce<Row | undefined>((shown, change) => shown && change?.id === shown.id ? patched({ row: shown, patch: change.patch }) ?? shown : shown, row), [row, changes])
    },
    useChange: <Input, Answer extends Row | null | void>(options: Parameters<typeof changing<Input, Answer>>[0]) => useMutation<Answer, Error, Input>(changing(options), client),
    change: <Input, Answer extends Row | null | void>({ input, ...options }: Parameters<typeof changing<Input, Answer>>[0] & { input: Input }) => client.getMutationCache().build(client, changing<Input, Answer>(options)).execute(input),
    read: (at = 'all') => show(at, client.getMutationCache().findAll(pending).map(changeOf)),
    load: (at = 'all') => client.prefetchQuery(query(at)),
    put: (row: Row) => put(row.id, row),
    seen: (row: Row) => find(row.id) && !client.isFetching(all) ? put(row.id, row) : undefined,
    drop: (id: string) => put(id, null),
    again: () => client.invalidateQueries(all),
    refresh: async (id: string) => {
      if (!one || !find(id)) return client.invalidateQueries(all)
      const turn = (turns.get(id) ?? 0) + 1
      turns.set(id, turn)
      const row = await one(id).catch((error: unknown) => {
        if (error instanceof Error && 'status' in error && error.status === 404) return null
        return undefined
      })
      if (turns.get(id) !== turn) return
      if (row === undefined) return client.invalidateQueries(all)
      await put(id, row)
    },
  }
}
