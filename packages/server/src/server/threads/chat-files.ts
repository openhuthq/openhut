import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import { fileInHome, homePathsIn, MAX_FILE_BYTES } from '@openhut/common/threads/thread.ts'
import { bot } from '../../core/bot.ts'
import type { ContentRef } from '../../core/bot.ts'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { log } from '../platform/events.ts'
import { fileStore } from '../platform/file-store.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { orgScope } from '../platform/org-scope.ts'
import { removal } from '../bots/removal.ts'
import { sleep } from '../bots/sleep.ts'

const OLD_OUTPUT_LIMIT = 8 << 20
const MAX_COPIES = 100
const MAX_NAME_BYTES = 255
const MAX_KEPT_BYTES = 2 * MAX_FILE_BYTES
const STAGE_MS = 30_000
const KEEP_MS = 60_000
const QUOTED_PATH = /`([^`\n]+)`/g
const HAS_EXT = /\.[A-Za-z0-9]{1,10}$/
const MEDIA: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain', csv: 'text/csv', json: 'application/json', html: 'text/html' }

export type Viewed = { body: Buffer; lasting?: boolean } | { asleep: true } | null

const staging = new Map<string, Promise<number>>()

export const chatFiles = {
  async save({ botId, threadId, name, mediaType, body }: { botId: string; threadId: string; name: string; mediaType: string; body: Buffer }): Promise<string> {
    const names = Array.from({ length: MAX_COPIES }, (_, i) => (i === 0 ? name : numbered({ name, copy: i + 1 })))
    const again = await unsent({ botId, threadId, names, body })
    if (again) return again
    const taken = new Set((await db.selectFrom('chat_file').select('name').where('agent_id', '=', botId).execute()).map((row) => row.name))
    for (const free of names.filter((each) => !taken.has(each))) {
      const made = await db.insertInto('chat_file').values({ agent_id: botId, thread_id: threadId, name: free, media_type: mediaType, size: body.length, md5: md5Of(body) })
        .onConflict((conflict) => conflict.columns(['agent_id', 'name']).doNothing()).returning('name').executeTakeFirst()
      if (made) return await stored({ botId, name: free, body })
    }
    throw new HttpError(409, `There are already ${MAX_COPIES} files called ${name} in this chat. Rename the file and try again.`)
  },

  async read({ botId, ref }: { botId: string; ref: ContentRef }): Promise<Buffer | null> {
    const name = uploadOf(ref)
    const row = name ? await uploadRow({ botId, name }) : undefined
    const body = row ? await bytesOf({ botId, row }) : null
    return body ?? bot.content.read(botId, ref)
  },

  async view({ botId, threadId, inside, messageId }: { botId: string; threadId: string; inside: string; messageId?: string }): Promise<Viewed> {
    const name = uploadOf({ kind: 'file', name: inside })
    const sent = !!messageId && !await stillWriting(messageId)
    if (!name && messageId && !sent && await sleep.isAwake(botId)) {
      const body = await bot.content.read(botId, { kind: 'file', name: inside })
      if (body) return { body }
    }
    const row = name ? await uploadRow({ botId, name }) : await keptRow({ botId, threadId, inside, messageId })
    const saved = row ? await bytesOf({ botId, row }) : null
    if (saved && row) {
      const cut = !name && Math.ceil(saved.length / 3) * 4 === OLD_OUTPUT_LIMIT
      if (cut && await sleep.isAwake(botId)) {
        const body = await restoreTail({ botId, inside, name: row.name, saved }).catch((err: unknown) => {
          log.warn({ event: 'thread.file_not_restored', agent: botId, error: messageOf(err) })
          return saved
        })
        return { body }
      }
      return { body: saved, lasting: !cut && sent && (!!name || (row.message_id ?? '~') <= messageId) }
    }
    if (!await sleep.isAwake(botId)) return { asleep: true }
    const body = await bot.content.read(botId, { kind: 'file', name: inside })
    return body ? { body } : null
  },

  async sizes({ botId, threadId, insides }: { botId: string; threadId: string; insides: string[] }): Promise<Map<string, number>> {
    if (!insides.length) return new Map()
    const uploads = insides.flatMap((inside) => uploadOf({ kind: 'file', name: inside }) ?? [])
    const size = sql<number>`coalesce(size, octet_length(body))`.as('size')
    const sent = uploads.length ? await db.selectFrom('chat_file').select(['name', size]).where('agent_id', '=', botId).where('kind', '=', 'upload').where('name', 'in', uploads).execute() : []
    const kept = await db.selectFrom('chat_file').select(['path', size]).where('agent_id', '=', botId).where('kind', '=', 'file').where('path', 'in', insides).orderBy(here(threadId)).orderBy('created_at').execute()
    return new Map([...sent.map((row) => [`uploads/${row.name}`, Number(row.size)] as const), ...kept.map((row) => [row.path ?? '', Number(row.size)] as const)])
  },

  async remove({ botId, names }: { botId: string; names: string[] }): Promise<string[]> {
    if (!names.length) return []
    const gone = await db.deleteFrom('chat_file').where('agent_id', '=', botId).where('kind', '=', 'upload').where('name', 'in', names).returning('name').execute()
    await forget({ botId, names: gone.map((row) => row.name) })
    const inHome = await bot.content.remove(botId, names.map((name) => ({ kind: 'upload', name })))
      .catch((err: unknown) => { log.warn({ event: 'thread.uploads_kept', agent: botId, error: messageOf(err) }); return [] })
    return [...new Set([...gone.map((row) => row.name), ...inHome.map((ref) => ref.name)])]
  },

  async uploadsIn({ botId, threadId }: { botId: string; threadId: string }): Promise<string[]> {
    return (await db.selectFrom('chat_file').select('name').where('agent_id', '=', botId).where('thread_id', '=', threadId).where('kind', '=', 'upload').execute()).map((row) => row.name)
  },

  async dropThread({ botId, threadId, keep }: { botId: string; threadId: string; keep: Set<string> }): Promise<void> {
    const gone = await db.deleteFrom('chat_file').where('agent_id', '=', botId).where('thread_id', '=', threadId).$if(!!keep.size, (query) => query.where('name', 'not in', [...keep])).returning('name').execute()
    await forget({ botId, names: gone.map((row) => row.name) })
  },

  async moveBodies(): Promise<number> {
    let moved = config.filesS3 ? await blobsToBucket() : 0
    for (;;) {
      const row = await db.selectFrom('chat_file').select(['agent_id', 'name', 'body']).where('body', 'is not', null).limit(1).executeTakeFirst()
      if (!row?.body) return moved
      const body = bytes(row.body)
      await fileStore.put(keyOf({ botId: row.agent_id, name: row.name }), body)
      await db.updateTable('chat_file').set({ body: null, size: body.length, md5: md5Of(body) }).where('agent_id', '=', row.agent_id).where('name', '=', row.name).execute()
      moved++
    }
  },

  async stage(botId: string): Promise<number> {
    let flight = staging.get(botId)
    if (!flight) {
      flight = copyIn(botId).finally(() => staging.delete(botId))
      staging.set(botId, flight)
    }
    return await within({ ms: STAGE_MS, work: flight }) ?? 1
  },

  async keep({ botId, threadId, messageId, text }: { botId: string; threadId: string; messageId: string; text: string }): Promise<{ kept: number; missing?: string[] }> {
    const insides = namedIn(text).filter((inside) => !uploadOf({ kind: 'file', name: inside }))
    if (!insides.length) return { kept: 0 }
    const known = await chatFiles.sizes({ botId, threadId, insides })
    const unknown = insides.filter((inside) => !known.has(inside))
    if (!await sleep.isAwake(botId)) return { kept: 0, missing: unknown }
    const until = Date.now() + KEEP_MS
    const found = await within({ ms: KEEP_MS, work: bot.content.stat(botId, insides.map((name) => ({ kind: 'file' as const, name }))) })
    const missing = found ? unknown.filter((inside) => !found.some(({ ref }) => ref.name === inside)) : []
    let total = 0
    let kept = 0
    for (const { ref, size } of found ?? []) {
      if (size > MAX_FILE_BYTES || total + size > MAX_KEPT_BYTES) continue
      const body = await within({ ms: until - Date.now(), work: bot.content.read(botId, ref) })
      if (!body || body.length !== size) continue
      total += body.length
      const last = await db.selectFrom('chat_file').select(sql<string>`coalesce(md5, md5(body))`.as('md5')).where('agent_id', '=', botId).where('thread_id', '=', threadId).where('kind', '=', 'file').where('path', '=', ref.name).orderBy('created_at', 'desc').executeTakeFirst()
      if (last?.md5 === md5Of(body)) continue
      const name = `${messageId}/${ref.name}`
      const made = await db.insertInto('chat_file').values({ agent_id: botId, thread_id: threadId, kind: 'file', path: ref.name, message_id: messageId, name, media_type: MEDIA[extOf(ref.name)] ?? 'application/octet-stream', size: body.length, md5: md5Of(body), staged: true })
        .onConflict((conflict) => conflict.columns(['agent_id', 'name']).doNothing()).returning('name').executeTakeFirst()
      if (!made) continue
      await stored({ botId, name, body })
      kept++
    }
    return { kept, missing }
  },
}

// Older Boat reads kept only the final 8 MiB of base64. Never replace a different revision at the same path.
const restoring = new Map<string, Promise<Buffer>>()

async function restoreTail({ botId, inside, name, saved }: { botId: string; inside: string; name: string; saved: Buffer }): Promise<Buffer> {
  const key = keyOf({ botId, name })
  const pending = restoring.get(key)
  if (pending) return pending
  const restore = async () => {
    const body = await bot.content.read(botId, { kind: 'file', name: inside })
    if (!body || body.length <= saved.length || !body.subarray(-saved.length).equals(saved)) return saved
    await fileStore.put(key, body)
    await db.updateTable('chat_file').set({ body: null, size: body.length, md5: md5Of(body) }).where('agent_id', '=', botId).where('name', '=', name).where('kind', '=', 'file').execute()
    return body
  }
  const flight = restore().finally(() => restoring.delete(key))
  restoring.set(key, flight)
  return flight
}

function uploadRow({ botId, name }: { botId: string; name: string }) {
  return db.selectFrom('chat_file').select(['name', 'body', 'message_id']).where('agent_id', '=', botId).where('kind', '=', 'upload').where('name', '=', name).executeTakeFirst()
}

// A copy from this thread comes first, then one from the bot's other threads: the path names the same file in its home.
const here = (threadId: string) => sql<boolean>`coalesce(thread_id = ${threadId}, false)`

// A bot often writes the same path again. A message shows the file as it was when it was sent, not the newest one.
function keptRow({ botId, threadId, inside, messageId }: { botId: string; threadId: string; inside: string; messageId?: string }) {
  return db.selectFrom('chat_file').select(['name', 'body', 'message_id']).where('agent_id', '=', botId).where('kind', '=', 'file').where('path', '=', inside).orderBy(here(threadId), 'desc')
    .$if(!!messageId, (query) => query.orderBy(sql<boolean>`message_id collate "C" <= ${messageId}`, 'desc')).orderBy('created_at', 'desc').executeTakeFirst()
}

const stillWriting = async (messageId: string) => !await db.selectFrom('message').select('id').where('id', '=', messageId).executeTakeFirst()

async function unsent({ botId, threadId, names, body }: { botId: string; threadId: string; names: string[]; body: Buffer }): Promise<string | undefined> {
  const same = await db.selectFrom('chat_file').select('name').where('agent_id', '=', botId).where('kind', '=', 'upload').where('name', 'in', names)
    .where((row) => row.or([row('thread_id', '=', threadId), row('thread_id', 'is', null)])).where(sql<string>`coalesce(md5, md5(body))`, '=', md5Of(body)).orderBy('created_at').execute()
  for (const { name } of same) {
    const named = await db.selectFrom('message').select('id').where('thread_id', '=', threadId).where(sql<boolean>`position(${`/uploads/${name}`} in body) > 0`).executeTakeFirst()
    if (named) continue
    await db.updateTable('chat_file').set({ thread_id: threadId }).where('agent_id', '=', botId).where('name', '=', name).execute()
    return name
  }
  return undefined
}

async function copyIn(botId: string): Promise<number> {
  const waiting = await db.selectFrom('chat_file').select('name').where('agent_id', '=', botId).where('kind', '=', 'upload').where('staged', '=', false).orderBy('created_at').execute()
  for (const [index, row] of waiting.entries()) {
    const found = await uploadRow({ botId, name: row.name })
    const body = found ? await bytesOf({ botId, row: found }) : null
    if (!body) continue
    const copied = await bot.content.write({ id: botId, ref: { kind: 'upload', name: row.name }, body })
      .catch((err: unknown) => { log.info({ event: 'thread.upload_waits', agent: botId, name: row.name, error: messageOf(err) }); return undefined })
    if (!copied) return waiting.length - index
    await db.updateTable('chat_file').set({ staged: true }).where('agent_id', '=', botId).where('name', '=', row.name).execute()
  }
  return 0
}

function within<T>({ ms, work }: { ms: number; work: Promise<T> }): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), ms) })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

function namedIn(text: string): string[] {
  const quoted = Array.from(text.matchAll(QUOTED_PATH), (match) => match[1].trim()).filter((path) => HAS_EXT.test(path))
  return [...new Set([...homePathsIn(text), ...quoted].flatMap((path) => fileInHome(path) ?? []))].slice(0, 50)
}

function uploadOf(ref: ContentRef): string | undefined {
  if (ref.kind === 'upload') return ref.name
  const parts = ref.kind === 'file' ? ref.name.split('/') : []
  return parts.length === 2 && parts[0] === 'uploads' ? parts[1] : undefined
}

const bytes = (body: Uint8Array): Buffer => Buffer.from(body.buffer, body.byteOffset, body.byteLength)

const md5Of = (body: Buffer): string => createHash('md5').update(body).digest('hex')

const keyOf = ({ botId, name }: { botId: string; name: string }): string => `${orgScope.current()}/${botId}/${createHash('sha256').update(name).digest('hex')}`

async function bytesOf({ botId, row }: { botId: string; row: { name: string; body: Uint8Array | null } }): Promise<Buffer | null> {
  return row.body ? bytes(row.body) : fileStore.get(keyOf({ botId, name: row.name }))
}

async function stored({ botId, name, body }: { botId: string; name: string; body: Buffer }): Promise<string> {
  try {
    await fileStore.put(keyOf({ botId, name }), body)
  } catch (err) {
    await db.deleteFrom('chat_file').where('agent_id', '=', botId).where('name', '=', name).execute()
    throw err
  }
  return name
}

async function blobsToBucket(): Promise<number> {
  const table = (await sql<{ name: string | null }>`select to_regclass('file_blob')::text as name`.execute(db)).rows[0]?.name
  if (!table) return 0
  const prefix = `${orgScope.current()}/`
  let moved = 0
  for (;;) {
    const row = (await sql<{ key: string; body: Uint8Array }>`select key, body from file_blob where starts_with(key, ${prefix}) limit 1`.execute(db)).rows[0]
    if (!row) return moved
    await fileStore.put(row.key, bytes(row.body))
    await sql`delete from file_blob where key = ${row.key}`.execute(db)
    moved++
  }
}

removal.on(async (botId) => {
  const rows = await db.selectFrom('chat_file').select('name').where('agent_id', '=', botId).execute()
  await forget({ botId, names: rows.map((row) => row.name) })
})

async function forget({ botId, names }: { botId: string; names: string[] }): Promise<void> {
  for (const name of names) await fileStore.remove(keyOf({ botId, name })).catch((err: unknown) => log.warn({ event: 'thread.file_kept_in_store', agent: botId, name, error: messageOf(err) }))
}

const extOf = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase()

function numbered({ name, copy }: { name: string; copy: number }): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot) : ''
  const stem = Array.from(dot > 0 ? name.slice(0, dot) : name)
  while (stem.length > 1 && Buffer.byteLength(`${stem.join('')}-${copy}${ext}`) > MAX_NAME_BYTES) stem.pop()
  return `${stem.join('')}-${copy}${ext}`
}
