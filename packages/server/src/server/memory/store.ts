import { sql, type Kysely, type Selectable } from 'kysely'
import { Page, type Change, type Receipt } from '@openhut/common/team/memory.ts'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { emit } from '../platform/events.ts'
import { orgScope } from '../platform/org-scope.ts'
import { HttpError } from '../platform/http-error.ts'

export async function migrateMemory(database: Kysely<Database>) {
  await sql`create table if not exists memory_page (
    org_id text not null, id text not null, topic text not null, title text not null, body text not null,
    links text[] not null, revision integer not null, redirect text, question text, primary key (org_id,id))`.execute(database)
  await sql`create table if not exists memory_change (
    org_id text not null, revision integer not null, author text not null, actor_id text not null, source text not null,
    event_id text, summary text not null, changes text not null, created_at timestamptz not null default now(),
    primary key (org_id,revision), unique (org_id,event_id))`.execute(database)
  await sql`create index if not exists memory_search on memory_page using gin
    (to_tsvector('simple', topic || ' ' || title || ' ' || body)) where redirect is null`.execute(database)
}

export type Source = { id: string; author: string; source: string; event?: string }
export type Patch = { before: Page | null; after: Page }
export class Stale extends HttpError {
  constructor() { super(409, 'This page changed. Recall the latest version and try again.') }
}

const fields = ['id', 'topic', 'title', 'body', 'links', 'revision', 'redirect', 'question'] as const
export const pages = (database = db) => database.selectFrom('memory_page').select(fields)
export async function list() {
  const rows = await db.selectFrom('memory_page as p')
    .innerJoin('memory_change as c', 'p.revision', 'c.revision')
    .select(['p.id', 'p.title', 'p.topic', 'p.body', 'p.links', 'p.revision', 'p.redirect', 'p.question',
      'c.actor_id as actorId', 'c.author', 'c.source', 'c.created_at'])
    .orderBy('p.topic').orderBy('p.title').execute()
  return rows.map(({ created_at, ...page }) => ({ ...page, createdAt: created_at.toISOString() }))
}

export async function search(question: string) {
  const words = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu))].filter((word) => !/^(?:what|are|we|the|is|a|an|of|to|when|how|our|in|for|on|and|do|did|who|was)$/.test(word)).slice(0, 24)
  if (!words.length) return []
  const match = sql`to_tsquery('simple', ${words.map((word) => word.slice(0, 80) + ':*').join(' | ')})`
  const vector = sql`to_tsvector('simple', topic || ' ' || title || ' ' || body)`
  return pages().where('redirect', 'is', null).where(sql<boolean>`${vector} @@ ${match}`)
    .orderBy(sql<number>`ts_rank(${vector}, ${match})`, 'desc').orderBy('revision', 'desc').limit(12).execute()
}

export function changeOf(row: Selectable<Database['memory_change']>): Change {
  return { revision: row.revision, actorId: row.actor_id, author: row.author, source: row.source, createdAt: row.created_at.toISOString(), summary: row.summary, changes: JSON.parse(row.changes) }
}

export const history = async (before?: number) => (await db.selectFrom('memory_change').selectAll()
  .$if(before !== undefined, (q) => q.where('revision', '<', before!)).orderBy('revision', 'desc').limit(30).execute()).map(changeOf)

export function unchanged(page: Page): Receipt {
  return { status: 'unchanged', page: page.id, revision: page.revision, summary: 'Already saved.' }
}

const key = (page: Pick<Page, 'topic' | 'title'>) => [page.topic, page.title].map((x) => x.trim().toLowerCase()).join('\n')
export async function commit(actor: Source, summary: string, patches: Patch[], base: number): Promise<Receipt> {
  const org = orgScope.current()
  const result = await db.transaction().execute(async (tx): Promise<Receipt> => {
    // Serialize only the short publication step. Model calls never hold this lock.
    await tx.selectFrom('org').select('id').where('id', '=', org).forUpdate().executeTakeFirstOrThrow()
    if (actor.event) {
      const old = await tx.selectFrom('memory_change').selectAll().where('event_id', '=', actor.event).executeTakeFirst()
      if (old) return { status: 'unchanged', page: changeOf(old).changes[0]!.after?.id ?? '', revision: old.revision, summary: old.summary }
    }
    const latest = (await tx.selectFrom('memory_change').select('revision').orderBy('revision', 'desc').executeTakeFirst())?.revision ?? 0
    if (latest !== base) throw new Stale()
    const revision = latest + 1
    const current = new Map((await tx.selectFrom('memory_page').select(['id','title','topic','revision','links','redirect']).execute()).map((p) => [p.id,p]))
    const touched = new Set<string>()
    for (const change of patches) {
      const id = change.after.id
      if (touched.has(id) || current.get(id)?.revision !== change.before?.revision) throw new Stale()
      touched.add(id)
      if (change.before && change.before.id !== id) throw new Stale()
      change.after = Page.parse({ ...change.after, revision })
      current.set(id, change.after)
    }
    const names = new Set<string>()
    for (const page of current.values()) {
      for (const id of page.links) if (!current.has(id) || id === page.id) throw new HttpError(409, 'Check the related pages. A link is missing or points to itself.')
      if (page.redirect) {
        if (current.get(page.redirect)?.redirect !== null) throw new HttpError(409, 'The original link needs a current destination.')
        continue
      }
      const name = key(page)
      if (names.has(name)) throw new HttpError(409, 'There is already a page with this name in this topic.')
      names.add(name)
    }
    for (const { before, after } of patches) {
      if (before) await tx.updateTable('memory_page').set(after).where('id', '=', after.id).execute()
      else await tx.insertInto('memory_page').values({ ...after, org_id: org }).execute()
    }
    await tx.insertInto('memory_change').values({ org_id: org, revision, author: actor.author, actor_id: actor.id, source: actor.source, event_id: actor.event ?? null, summary, changes: JSON.stringify(patches) }).execute()
    return { status: patches.some((p) => p.after.question) ? 'conflict' : 'updated', revision, page: patches.find((p) => !p.after.redirect)?.after.id ?? '', summary }
  })
  if (result.status !== 'unchanged') emit({ name: 'memory.updated', target: { type: 'memory', id: String(result.revision) } })
  return result
}
