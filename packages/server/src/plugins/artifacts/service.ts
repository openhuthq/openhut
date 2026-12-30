import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { extname } from 'node:path'
import { sql, type ExpressionBuilder, type Selectable, type Transaction } from 'kysely'
import type { Artifact, ArtifactAccess, ArtifactCard, ArtifactKind, ArtifactVersion, ArtifactView, SharedArtifact, UpdateArtifact } from '@openhut/common/artifacts.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { removal } from '../../server/bots/removal.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, log } from '../../server/platform/events.ts'
import { fileStore } from '../../server/platform/file-store.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { keyFor } from '../../server/platform/secrets.ts'
import { isAdmin, type Caller } from '../../server/team/identity.ts'

export const MAX_FILES = 200
export const MAX_BYTES = 10 * 1024 * 1024
const KEPT_VERSIONS = 20
const SIGNED_MS = 12 * 60 * 60_000
const HOUR_MS = 60 * 60_000
const KEPT_MS = 60 * 60_000
const key = keyFor('artifacts')
type SavedCard = ArtifactCard & { ver: number }
const shown = new Map<string, { at: number; card: SavedCard }[]>()

type Row = Selectable<Database['artifact']>
type FileInput = { path: string; text?: string; base64?: string; body?: Buffer }
export type Role = 'manage' | 'view' | undefined

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel', '.ppt': 'application/vnd.ms-powerpoint',
  '.zip': 'application/zip', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg',
}
const KINDS: Record<string, ArtifactKind> = { '.html': 'page', '.htm': 'page', '.pdf': 'pdf', '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.gif': 'image', '.svg': 'image', '.md': 'md' }

export const typeOf = (path: string): string => TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
export const kindOf = (entry: string): ArtifactKind => KINDS[extname(entry).toLowerCase()] ?? 'file'
const isText = (type: string): boolean => type.includes('charset=utf-8') || type === 'image/svg+xml'

export function cleanPath(path: string): string {
  const parts = path.replaceAll('\\', '/').split('/').filter((part) => part && part !== '.')
  if (parts.includes('..')) throw new HttpError(400, `${path} goes outside the artifact. Use a path like assets/chart.js.`, { param: 'files' })
  const clean = parts.join('/')
  if (!clean || clean.length > 200) throw new HttpError(400, `${path || 'A file'} needs a path of 1 to 200 characters, like index.html.`, { param: 'files' })
  return clean
}

export function roleOf({ uses, email, holdsToken, access, people }: { uses: boolean; email?: string; holdsToken?: boolean; access: ArtifactAccess; people: string[] }): Role {
  if (uses) return 'manage'
  if (email && (people.includes(email.toLowerCase()) || access !== 'private')) return 'view'
  if (access === 'link' && holdsToken) return 'view'
  return undefined
}

export function sign({ id, now = Date.now(), ms = SIGNED_MS }: { id: string; now?: number; ms?: number }): string {
  const step = Math.min(ms, HOUR_MS)
  const exp = Math.ceil((now + ms) / step) * step / 1000
  return `${exp}.${mac({ id, exp })}`
}

export function verify({ id, sig, now = Date.now() }: { id: string; sig: string; now?: number }): boolean {
  const [exp, given = ''] = sig.split('.')
  if (!/^\d+$/.test(exp ?? '') || Number(exp) * 1000 <= now) return false
  const expected = Buffer.from(mac({ id, exp: Number(exp) }))
  const actual = Buffer.from(given)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

const mac = ({ id, exp }: { id: string; exp: number }): string => createHmac('sha256', key).update(`${id}.${exp}`).digest('base64url')
const srcOf = ({ id, entry, ver }: { id: string; entry: string; ver?: number }): string => {
  const at = ver ? `${id}~${ver}` : id
  return `/a/${at}/${sign({ id: at })}/${entry.split('/').map(encodeURIComponent).join('/')}`
}
const filesAt = (ver?: number) => (eb: ExpressionBuilder<Database, 'artifact_file'>) => ver
  ? eb.and([eb('artifact_file.from_ver', '<=', ver), eb.or([eb('artifact_file.to_ver', 'is', null), eb('artifact_file.to_ver', '>=', ver)])])
  : eb('artifact_file.to_ver', 'is', null)
const newArtifactId = (): string => `art_${randomBytes(18).toString('base64url').replace(/[-_]/g, 'x').toLowerCase()}`
const newShareToken = (): string => randomBytes(24).toString('base64url')
const missing = (): HttpError => new HttpError(404, 'That artifact doesn’t exist, or you can’t open it.')
const notYours = (id: string): HttpError => new HttpError(404, `You have no artifact ${id}. Check read_artifact with no artifact.`, { param: 'artifact' })
const titleIn = (html: string): string | undefined => /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim().slice(0, 80) || undefined
const uses = ({ actor, botId }: { actor: Caller; botId: string }): Promise<boolean> => botService.requireUse({ actor, id: botId }).then(() => true, () => false)
const manages = async ({ actor, row }: { actor: Caller; row: Row }): Promise<boolean> =>
  (row.agent_id ? await uses({ actor, botId: row.agent_id }) : isAdmin(actor)) || !!(await db.selectFrom('team_app').select('id').where('artifact', '=', row.id).where('owner', '=', actor.id).executeTakeFirst())

async function sizes(ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map()
  const rows = await db.selectFrom('artifact_file').innerJoin('artifact', 'artifact.id', 'artifact_file.artifact_id')
    .select(['artifact.id', sql<number>`coalesce(artifact_file.size, octet_length(artifact_file.body))`.as('size')])
    .where('artifact.id', 'in', ids).where(filesAt()).whereRef('artifact_file.path', '=', 'artifact.entry').execute()
  return new Map(rows.map((row) => [row.id, Number(row.size)]))
}

function artifactOf({ row, size }: { row: Row; size: number }): Artifact {
  return { id: row.id, title: row.title, kind: kindOf(row.entry), access: row.access, size, agentId: row.agent_id ?? '', entry: row.entry, ver: row.ver, createdBy: row.created_by, updatedAt: new Date(row.updated_at).toISOString() }
}

async function artifactsOf(rows: Row[]): Promise<Artifact[]> {
  const sized = await sizes(rows.map((row) => row.id))
  return rows.map((row) => artifactOf({ row, size: sized.get(row.id) ?? 0 }))
}

function bodyOf(file: FileInput): Buffer {
  if (file.body) return file.body
  if ((file.text === undefined) === (file.base64 === undefined)) throw new HttpError(400, `Send ${file.path} as text or as base64, not both or neither.`, { param: 'files' })
  return file.text === undefined ? Buffer.from(file.base64 ?? '', 'base64') : Buffer.from(file.text)
}

async function found(id: string): Promise<Row> {
  const row = await db.selectFrom('artifact').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw missing()
  return row
}

async function versionOf({ botId, artifact, ver }: { botId: string | null; artifact: string; ver?: number }): Promise<{ row: Row; at?: number }> {
  const row = await db.selectFrom('artifact').selectAll().where('id', '=', artifact).where('agent_id', 'is not distinct from', botId).executeTakeFirst()
  if (!row) throw notYours(artifact)
  if (!ver || ver === row.ver) return { row }
  if (!await db.selectFrom('artifact_version').select('ver').where('artifact_id', '=', artifact).where('ver', '=', ver).executeTakeFirst()) throw new HttpError(404, `${artifact} has no version ${ver} kept. Read it without ver to see its versions.`, { param: 'ver' })
  return { row, at: ver }
}

async function managed({ actor, id }: { actor: Caller; id: string }): Promise<Row> {
  const row = await found(id)
  const role = roleOf({ uses: await manages({ actor, row }), email: actor.email, access: row.access, people: row.people })
  if (!role) throw missing()
  if (role !== 'manage') throw new HttpError(403, 'Only people who can use this bot can share or delete this.')
  return row
}

async function changeAccess({ row, access, add = [], remove = [] }: { row: Row; access?: ArtifactAccess } & Omit<UpdateArtifact, 'access'>): Promise<Row> {
  const next = access ?? row.access
  const gone = new Set(remove.map((email) => email.toLowerCase()))
  const people = [...new Set([...row.people, ...add.map((email) => email.toLowerCase())])].filter((email) => !gone.has(email))
  const shareToken = next === 'link' ? row.share_token ?? newShareToken() : null
  const changed = await db.updateTable('artifact').set({ access: next, people, share_token: shareToken, updated_at: new Date() }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
  emit({ name: 'artifact.updated', target: { type: 'artifact', id: row.id, agentId: row.agent_id } })
  return changed
}

async function versionsOf(row: Row): Promise<ArtifactVersion[]> {
  const rows = await db.selectFrom('artifact_version').select(['ver', 'title', 'note', 'created_at']).where('artifact_id', '=', row.id).orderBy('ver', 'desc').execute()
  return rows.map((each) => ({ ver: each.ver, title: each.title, note: each.note, createdAt: new Date(each.created_at).toISOString(), src: srcOf({ id: row.id, entry: row.entry, ver: each.ver }) }))
}

async function viewOf({ row, canManage }: { row: Row; canManage: boolean }): Promise<ArtifactView> {
  const [artifact] = await artifactsOf([row])
  const versions = canManage ? await versionsOf(row) : undefined
  return { ...artifact!, src: srcOf(row), canManage, people: canManage ? row.people : [], ...canManage && row.access === 'link' && row.share_token && { shareUrl: `/share/${row.share_token}` }, ...versions && { versions } }
}

function showCard({ botId, threadId, artifact }: { botId: string; threadId?: string; artifact: Artifact }): void {
  if (!threadId) return
  const key = `${botId}:${threadId}`
  const others = (shown.get(key) ?? []).filter(({ card }) => card.id !== artifact.id)
  shown.set(key, [...others, { at: Date.now(), card: { id: artifact.id, title: artifact.title, kind: artifact.kind, access: artifact.access, size: artifact.size, ver: artifact.ver } }])
}

export const artifactService = {
  async publish({ botId, threadId, createdBy, artifact, title, note = '', files, remove = [], ver }: { botId: string | null; threadId?: string; createdBy: string; artifact?: string; title?: string; note?: string; files: FileInput[]; remove?: string[]; ver?: number }): Promise<Artifact> {
    const bodies = [...new Map(files.map((file) => [cleanPath(file.path), { path: cleanPath(file.path), body: bodyOf(file) }])).values()]
    const removed = remove.map(cleanPath)
    if (bodies.length > MAX_FILES) throw tooMany()
    if (bodies.reduce((sum, file) => sum + file.body.length, 0) > MAX_BYTES) throw tooBig()
    const sentKeys = new Map(bodies.map((file) => [file.path, newKey(botId)]))
    const dropped: string[] = []
    const save = () => db.transaction().execute(async (trx) => {
      const existing = artifact ? await trx.selectFrom('artifact').selectAll().where('id', '=', artifact).where('agent_id', 'is not distinct from', botId).forUpdate().executeTakeFirst() : undefined
      if (artifact && !existing) throw notYours(artifact)
      if (existing && ver !== undefined && ver !== existing.ver) throw new HttpError(409, `Changed since you read it (now v${existing.ver}). Read it again.`, { param: 'ver' })
      const entry = existing?.entry ?? newEntry(bodies.map((file) => file.path))
      const sent = bodies.find((file) => file.path === entry)
      const named = title?.trim() || (!existing?.titled && sent && kindOf(entry) === 'page' ? titleIn(sent.body.toString()) : undefined)
      const saved = existing
        ? await trx.updateTable('artifact').set({ title: named ?? existing.title, titled: existing.titled || !!title?.trim(), ver: existing.ver + 1, updated_at: new Date() }).where('id', '=', existing.id).returningAll().executeTakeFirstOrThrow()
        : await trx.insertInto('artifact').values({ id: newArtifactId(), agent_id: botId, created_by: createdBy, title: named ?? entry.split('/').at(-1)!, titled: !!title?.trim(), entry }).returningAll().executeTakeFirstOrThrow()
      const replaced = [...removed, ...bodies.map((file) => file.path)]
      if (existing) {
        await trx.insertInto('artifact_version').values({ artifact_id: saved.id, ver: existing.ver, title: existing.title, created_at: existing.updated_at }).onConflict((conflict) => conflict.doNothing()).execute()
        if (replaced.length) await trx.updateTable('artifact_file').set({ to_ver: existing.ver }).where('artifact_id', '=', saved.id).where('to_ver', 'is', null).where('path', 'in', replaced).execute()
        dropped.push(...keysOf(await trx.deleteFrom('artifact_file').where('artifact_id', '=', saved.id).where('to_ver', '<=', saved.ver - KEPT_VERSIONS).returning('key').execute()))
        await trx.deleteFrom('artifact_version').where('artifact_id', '=', saved.id).where('ver', '<=', saved.ver - KEPT_VERSIONS).execute()
      }
      for (const file of bodies) await trx.insertInto('artifact_file').values({ artifact_id: saved.id, path: file.path, type: typeOf(file.path), key: sentKeys.get(file.path), size: file.body.length, from_ver: saved.ver }).execute()
      await trx.insertInto('artifact_version').values({ artifact_id: saved.id, ver: saved.ver, title: saved.title, note: note.trim() }).execute()
      const totals = await trx.selectFrom('artifact_file').select([sql<number>`count(*)`.as('count'), sql<number>`coalesce(sum(coalesce(size, octet_length(body))), 0)`.as('bytes'), sql<boolean>`bool_or(path = ${entry})`.as('hasEntry')])
        .where('artifact_id', '=', saved.id).where(filesAt()).executeTakeFirstOrThrow()
      if (Number(totals.count) > MAX_FILES) throw tooMany()
      if (Number(totals.bytes) > MAX_BYTES) throw tooBig()
      if (!totals.hasEntry) throw new HttpError(400, `Keep ${entry}: the artifact opens from it.`, { param: 'remove' })
      return saved
    })
    // The bytes go first, so a saved artifact never points at a file that isn't there.
    const row = await Promise.all(bodies.map((file) => fileStore.put(sentKeys.get(file.path)!, file.body))).then(save).catch(async (err: unknown) => {
      await forget([...sentKeys.values()])
      throw err
    })
    await forget(dropped)
    const [published] = await artifactsOf([row])
    if (botId) showCard({ botId, threadId, artifact: published! })
    emit({ name: 'artifact.saved', target: { type: 'artifact', id: row.id, agentId: botId } })
    return published!
  },

  cards({ botId, threadId, since }: { botId: string; threadId: string; since: Date }): { type: 'data-artifact'; data: SavedCard }[] {
    const key = `${botId}:${threadId}`
    const saved = (shown.get(key) ?? []).filter(({ at }) => Date.now() - at <= KEPT_MS && at >= since.getTime())
    shown.delete(key)
    return saved.map(({ card }) => ({ type: 'data-artifact', data: card }))
  },

  async files({ botId, artifact, ver }: { botId: string | null; artifact: string; ver?: number }): Promise<{ ver: number; latest: number; files: { path: string; body: Buffer }[] }> {
    const { row, at } = await versionOf({ botId, artifact, ver })
    const files = await db.selectFrom('artifact_file').select(['path', 'key', 'body']).where('artifact_id', '=', artifact).where(filesAt(at)).orderBy('path').execute()
    return { ver: at ?? row.ver, latest: row.ver, files: await Promise.all(files.map(async (file) => ({ path: file.path, body: await bytesOf(file) }))) }
  },

  async read({ botId, artifact, path, ver }: { botId: string | null; artifact: string; path?: string; ver?: number }): Promise<string> {
    const { row, at } = await versionOf({ botId, artifact, ver })
    if (path === undefined) {
      const files = await db.selectFrom('artifact_file').select(['path', 'type', sql<number>`coalesce(size, octet_length(body))`.as('size')]).where('artifact_id', '=', artifact).where(filesAt(at)).orderBy('path').execute()
      const versions = await db.selectFrom('artifact_version').select(['ver', 'note']).where('artifact_id', '=', artifact).orderBy('ver', 'desc').execute()
      return JSON.stringify({ id: row.id, title: row.title, ver: at ?? row.ver, access: row.access, entry: row.entry, files: files.map((file) => ({ ...file, size: Number(file.size) })), versions })
    }
    const file = await db.selectFrom('artifact_file').select(['type', 'key', 'body']).where('artifact_id', '=', artifact).where(filesAt(at)).where('path', '=', cleanPath(path)).executeTakeFirst()
    if (!file) throw new HttpError(404, `${artifact} has no file ${path}. Read it without a path to list its files.`, { param: 'path' })
    const body = await bytesOf(file)
    if (!isText(file.type)) return `${path} is a ${file.type} file of ${body.length} bytes. Call read_artifact with to, and open it on your computer.`
    return body.toString()
  },

  async listForBot({ botId }: { botId: string }): Promise<Artifact[]> {
    return artifactsOf(await db.selectFrom('artifact').selectAll().where('agent_id', '=', botId).orderBy('updated_at', 'desc').execute())
  },

  async shareAsBot({ botId, artifact, ...change }: { botId: string; artifact: string; access?: ArtifactAccess } & Omit<UpdateArtifact, 'access'>): Promise<Row> {
    const row = await db.selectFrom('artifact').selectAll().where('id', '=', artifact).where('agent_id', '=', botId).executeTakeFirst()
    if (!row) throw notYours(artifact)
    return changeAccess({ row, ...change })
  },

  async list({ actor, botId }: { actor: Caller; botId: string }): Promise<Artifact[]> {
    const rows = await db.selectFrom('artifact').selectAll().where('agent_id', '=', botId).orderBy('updated_at', 'desc').execute()
    const canUse = await uses({ actor, botId })
    return artifactsOf(rows.filter((row) => roleOf({ uses: canUse, email: actor.email, access: row.access, people: row.people })))
  },

  async view({ actor, id }: { actor: Caller; id: string }): Promise<ArtifactView> {
    const row = await found(id)
    const role = roleOf({ uses: await manages({ actor, row }), email: actor.email, access: row.access, people: row.people })
    if (!role) throw missing()
    return viewOf({ row, canManage: role === 'manage' })
  },

  async update({ actor, id, patch }: { actor: Caller; id: string; patch: UpdateArtifact }): Promise<ArtifactView> {
    return viewOf({ row: await changeAccess({ row: await managed({ actor, id }), ...patch }), canManage: true })
  },

  async resetLink({ actor, id }: { actor: Caller; id: string }): Promise<ArtifactView> {
    const row = await managed({ actor, id })
    if (row.access !== 'link') throw new HttpError(400, 'Set access to Anyone with the link first.', { param: 'access' })
    const next = await db.updateTable('artifact').set({ share_token: newShareToken() }).where('id', '=', id).returningAll().executeTakeFirstOrThrow()
    return viewOf({ row: next, canManage: true })
  },

  async remove({ actor, id }: { actor: Caller; id: string }): Promise<void> {
    const row = await managed({ actor, id })
    const cleanup = await db.transaction().execute((tx) => artifactService.drop({ tx, id }))
    emit({ name: 'artifact.deleted', actor, target: { type: 'artifact', id, agentId: row.agent_id } })
    await cleanup?.()
  },

  async drop({ tx, id, draft }: { tx: Transaction<Database>; id: string; draft?: number }) {
    const row = await tx.selectFrom('artifact').select(['ver', 'access']).where('id', '=', id).forUpdate().executeTakeFirst()
    if (!row || (draft !== undefined && (row.ver !== draft || row.access !== 'private'))) return
    const gone = await tx.selectFrom('artifact_file').select('key').where('artifact_id', '=', id).execute()
    await tx.deleteFrom('artifact').where('id', '=', id).execute()
    return () => forget(keysOf(gone))
  },

  // Files saved before artifacts used the file store.
  async moveBodies(): Promise<number> {
    for (let moved = 0; ; moved++) {
      const row = await db.selectFrom('artifact_file').innerJoin('artifact', 'artifact.id', 'artifact_file.artifact_id').select(['artifact.agent_id', 'artifact_file.artifact_id', 'artifact_file.path', 'artifact_file.from_ver', 'artifact_file.body']).where('artifact_file.body', 'is not', null).limit(1).executeTakeFirst()
      if (!row?.body) return moved
      const key = newKey(row.agent_id)
      await fileStore.put(key, Buffer.from(row.body))
      await db.updateTable('artifact_file').set({ key, size: row.body.length, body: null }).where('artifact_id', '=', row.artifact_id).where('path', '=', row.path).where('from_ver', '=', row.from_ver).execute()
    }
  },

  async shared({ token }: { token: string }): Promise<SharedArtifact> {
    const row = await db.selectFrom('artifact')
      .selectAll('artifact').select((eb) => eb.selectFrom('agent').select('name').whereRef('agent.id', '=', 'artifact.agent_id').as('agentName'))
      .where('artifact.share_token', '=', token).where('artifact.access', '=', 'link').executeTakeFirst()
    if (!row) throw missing()
    return { id: row.id, title: row.title, kind: kindOf(row.entry), agentName: row.agentName ?? 'OpenHut', src: srcOf(row) }
  },

  async file({ id: at, sig, path }: { id: string; sig: string; path: string }): Promise<{ type: string; body: Uint8Array; kind: ArtifactKind; name: string; app: boolean }> {
    if (!verify({ id: at, sig })) throw missing()
    const [id = '', ver] = at.split('~')
    const row = await found(id)
    const wanted = path ? cleanPath(path) : row.entry
    const tried = extname(wanted) ? [wanted] : [wanted, `${wanted}/index.html`, row.entry]
    const files = await db.selectFrom('artifact_file').select(['path', 'type', 'key', 'body']).where('artifact_id', '=', id).where(filesAt(ver ? Number(ver) : undefined)).where('path', 'in', tried).execute()
    const file = tried.map((each) => files.find((one) => one.path === each)).find(Boolean)
    if (!file) throw new HttpError(404, 'That file isn’t in this artifact.')
    const app = file.type.startsWith('text/html') && !!(await db.selectFrom('team_app').select('id').where('artifact', '=', id).executeTakeFirst())
    return { type: file.type, body: await bytesOf(file), kind: kindOf(row.entry), name: file.path.split('/').at(-1)!, app }
  },
}

export const tooMany = (): HttpError => new HttpError(400, `An artifact holds at most ${MAX_FILES} files. Remove some and publish again.`, { param: 'files' })
export const tooBig = (): HttpError => new HttpError(400, 'An artifact holds at most 10 MB. Shrink or remove files and publish again.', { param: 'files' })
const newKey = (botId: string | null): string => `${orgScope.current()}/${botId ?? 'apps'}/artifacts/${randomBytes(18).toString('hex')}`
const keysOf = (rows: { key: string | null }[]): string[] => rows.flatMap((row) => row.key ?? [])

async function bytesOf(file: { key: string | null; body: Uint8Array | null }): Promise<Buffer> {
  const body = file.body ? Buffer.from(file.body) : file.key ? await fileStore.get(file.key) : null
  if (!body) throw new HttpError(404, 'That file is missing from the file store.')
  return body
}

async function forget(keys: string[]): Promise<void> {
  for (const key of keys) await fileStore.remove(key).catch((err: unknown) => log.warn({ event: 'artifact.file_kept_in_store', key, error: messageOf(err) }))
}

removal.on(async (botId) => {
  const apps = db.selectFrom('team_app').select('artifact').where('artifact', 'is not', null)
  await db.updateTable('artifact').set({ agent_id: null }).where('agent_id', '=', botId).where('id', 'in', apps).execute()
  const gone = await db.selectFrom('artifact_file').innerJoin('artifact', 'artifact.id', 'artifact_file.artifact_id').select('artifact_file.key').where('artifact.agent_id', '=', botId).execute()
  await db.deleteFrom('artifact').where('agent_id', '=', botId).execute()
  await forget(keysOf(gone))
})

function newEntry(paths: string[]): string {
  if (paths.includes('index.html')) return 'index.html'
  if (paths.length === 1) return paths[0]!
  throw new HttpError(400, 'A new artifact needs an index.html, or exactly one file.', { param: 'files' })
}
