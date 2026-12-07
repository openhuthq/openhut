import * as z from 'zod/mini'
import { HttpError } from '../../../src/server/platform/http-error.ts'
import { changed, idOf, keyOf, recordsService, type Held, type PutRecord, type Secret } from '../../../src/server/platform/records.ts'

export type FakeRecords = ReturnType<typeof useFakeRecords>
type Write = Omit<PutRecord, 'collection' | 'id' | 'parent'> & { collection: Held['collection']; id: string; parent?: string; deleted?: boolean }

export function useFakeRecords({ by = 'this-device' }: { by?: string } = {}) {
  const rows = new Map<string, Held>()
  const seen = new Map<string, number>()
  const outbox: Write[] = []
  const leases: string[] = []
  let offline = false

  const see = (row: Held): Held => {
    const key = keyOf({ collection: row.collection, id: row.id })
    if (row.ver < (seen.get(key) ?? 0)) throw new HttpError(502, 'OpenHut Cloud sent an older copy than this computer has seen.')
    seen.set(key, row.ver)
    return row
  }
  const store = async (row: Held): Promise<Held> => {
    rows.set(keyOf({ collection: row.collection, id: row.id }), row)
    await changed({ collection: row.collection, id: row.id, ver: row.ver })
    return row
  }

  async function put({ deleted = false, ...input }: Write): Promise<Held | null> {
    if (offline && input.queue) {
      outbox.push({ ...input, deleted })
      return null
    }
    if (offline) throw new HttpError(502, 'OpenHut Cloud didn’t answer. Check this computer’s internet connection.')
    let patch = { value: input.value, secret: input.secret }
    for (;;) {
      const key = keyOf(input)
      const current = rows.get(key)
      if (!current || current.ver === (seen.get(key) ?? 0)) {
        const { collection, id, parent, personal } = input
        return see(await store({ collection, id, parent, ver: (current?.ver ?? 0) + 1, by, value: deleted ? null : patch.value, secret: deleted ? undefined : patch.secret, personal, deleted: deleted || undefined }))
      }
      see(current)
      if (!input.reapply) throw new HttpError(409, 'Someone changed this a moment ago. Try again.')
      const next = await input.reapply(current)
      if (!next) return current
      patch = { value: next.value, secret: next.secret }
    }
  }

  Object.assign(recordsService, {
    list: async ({ collection, parent }: { collection: Held['collection']; parent?: string }) =>
      [...rows.values()].filter((row) => row.collection === collection && (parent === undefined || row.parent === parent) && !row.deleted).map(see),
    get: async ({ collection, id }: { collection: Held['collection']; id: string }) => {
      const row = rows.get(keyOf({ collection, id }))
      return row?.collection === collection ? see(row) : null
    },
    put: (input: PutRecord) => put({ ...input, id: idOf(input) }),
    remove: async ({ collection, id, queue }: { collection: Held['collection']; id: string; queue?: boolean }) => {
      const current = rows.get(keyOf({ collection, id }))
      if (current?.collection === collection && !current.deleted) await put({ ...current, value: null, queue, deleted: true, reapply: (latest) => latest.deleted ? null : { value: null } })
    },
    lease: async ({ collection, id, refresh }: { collection: Held['collection']; id: string; refresh: (secret: Secret) => Promise<Secret> }) => {
      if (offline) throw new HttpError(502, 'OpenHut Cloud didn’t answer. Check this computer’s internet connection.')
      const current = rows.get(id)
      if (!current || current.deleted || current.collection !== collection) throw new HttpError(404, 'That record doesn’t exist anymore.')
      leases.push(id)
      see(current)
      const secret = await refresh(z.parse(z.record(z.string(), z.unknown()), current.secret))
      return put({ ...current, value: current.value, secret }).then((saved) => saved ?? current)
    },
    held: async (id: string) => seen.get(id) ?? 0,
    drain: async () => undefined,
  })

  return {
    rows,
    outbox,
    leases,

    async offline(on: boolean): Promise<void> {
      offline = on
      if (on) return
      for (const input of outbox.splice(0)) await put({ ...input, queue: false, reapply: (current) => current.deleted ? null : { value: input.value, secret: input.secret } })
    },

    write(row: Omit<Held, 'ver' | 'by'> & { by?: string }): Promise<Held> {
      return store({ by: 'other-device', ...row, ver: (rows.get(keyOf({ collection: row.collection, id: row.id }))?.ver ?? 0) + 1 })
    },
  }
}
