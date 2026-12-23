import { sql, type Selectable } from 'kysely'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { emit } from '../platform/events.ts'
import { roster } from '../team/people.ts'

export type MemberRow = Selectable<Database['thread_member']>

export const threadMembers = {
  async join({ threadId, emails, at = new Date(), mentioned = false, seen }: { threadId: string; emails: string[]; at?: Date; mentioned?: boolean; seen?: Date }): Promise<void> {
    const people = emails.length ? await db.selectFrom(roster()).select('email').where('email', 'in', [...new Set(emails)]).where('removed_at', 'is', null).execute() : []
    if (!people.length) return
    await db.insertInto('thread_member').values(people.map(({ email }) => ({ thread_id: threadId, email, joined_at: at, ...mentioned && { mentioned_at: at }, ...seen && { seen_at: seen } })))
      .onConflict((conflict) => conflict.columns(['thread_id', 'email']).doUpdateSet({
        joined_at: sql`coalesce(thread_member.joined_at, excluded.joined_at)`,
        ...(mentioned || seen) && { snoozed_until: null },
        ...mentioned && { mentioned_at: sql`excluded.mentioned_at` },
        ...seen && { seen_at: sql`excluded.seen_at` },
      })).execute()
    emit({ name: 'thread.updated', target: { type: 'thread', id: threadId } })
  },

  async mark({ threadId, email, seen, archived, snoozedUntil }: { threadId: string; email: string; seen?: Date; archived?: Date | null; snoozedUntil?: Date | null }): Promise<void> {
    const change = { ...seen && { seen_at: seen }, ...snoozedUntil !== undefined && { snoozed_until: snoozedUntil }, ...archived !== undefined && { archived_at: archived, snoozed_until: null } }
    await db.insertInto('thread_member').values({ thread_id: threadId, email, joined_at: null, seen_at: null, archived_at: null, mentioned_at: null, ...change })
      .onConflict((conflict) => conflict.columns(['thread_id', 'email']).doUpdateSet(change)).execute()
    emit({ name: 'thread.updated', target: { type: 'thread', id: threadId } })
  },

  async revive(threadId: string): Promise<void> {
    await db.updateTable('thread_member').set({ archived_at: null }).where('thread_id', '=', threadId).where('archived_at', 'is not', null).execute()
  },

  async of(email: string): Promise<Map<string, MemberRow>> {
    const rows = await db.selectFrom('thread_member').selectAll().where('email', '=', email).execute()
    return new Map(rows.map((row) => [row.thread_id, row]))
  },
}
