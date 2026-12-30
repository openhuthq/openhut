import type { SendChat } from '@openhut/common/threads/thread.ts'

export type Unsent<M> = Pick<SendChat, 'people' | 'replyTo' | 'typedAfter' | 'edited'> & { thread: string; message: M; later?: boolean; state: 'sending' | 'waiting'; problem?: string }

export function outbox<M extends { id: string }>({ storage, prefix, online, post }: { storage: Storage; prefix: string; online: () => boolean; post: (row: Unsent<M>) => Promise<unknown> }) {
  const watchers = new Set<() => void>()
  const sending = new Set<string>()
  let rows = restored()

  function restored(): Unsent<M>[] {
    const read = (key: string): Unsent<M>[] => {
      try { return [{ ...JSON.parse(storage.getItem(key)!) as Unsent<M>, state: 'waiting' }] } catch { return [] }
    }
    try { return Object.keys(storage).filter((key) => key.startsWith(prefix)).sort().flatMap(read) } catch { return [] }
  }
  const save = (row: Unsent<M>) => {
    try { storage.setItem(prefix + row.message.id, JSON.stringify({ ...row, typedAfter: undefined })) } catch { return }
  }
  const put = (next: Unsent<M>[]) => {
    rows = next
    for (const tell of watchers) tell()
  }
  const change = (id: string, patch: Partial<Unsent<M>>) => put(rows.map((row) => row.message.id === id ? { ...row, ...patch } : row))
  const watch = (tell: () => void) => {
    watchers.add(tell)
    return () => { watchers.delete(tell) }
  }
  const forget = (ids: string[]) => {
    if (!rows.some((row) => ids.includes(row.message.id))) return
    for (const id of ids) try { storage.removeItem(prefix + id) } catch { break }
    put(rows.filter((row) => !ids.includes(row.message.id)))
  }
  const sent = (row: Unsent<M>) => new Promise<void>((done) => {
    const { id } = row.message
    const stop = watch(() => { if (!rows.some((each) => each.message.id === id)) done() })
    void post(row).then(() => forget([id]), (error: unknown) => change(id, { state: 'waiting', typedAfter: undefined, problem: online() && error instanceof Error ? error.message : undefined })).finally(() => { stop(); done() })
  })
  const flush = async (thread: string) => {
    if (sending.has(thread)) return
    sending.add(thread)
    const next = () => rows.find((row) => row.thread === thread && row.state === 'sending')
    for (let row = next(); row; row = next()) await sent(row)
    sending.delete(thread)
  }
  const again = (id?: string) => {
    if (!online()) return
    put(rows.map((row) => row.state === 'waiting' && (!id || row.message.id === id) ? { ...row, state: 'sending', problem: undefined } : row))
    for (const thread of new Set(rows.map((row) => row.thread))) void flush(thread)
  }
  return {
    read: () => rows,
    watch,
    forget,
    again,
    send: (given: Omit<Unsent<M>, 'state' | 'problem'>) => {
      const row: Unsent<M> = online() ? { ...given, state: 'sending' } : { ...given, state: 'waiting', typedAfter: undefined }
      save(row)
      put([...rows, row])
      void flush(row.thread)
    },
  }
}
