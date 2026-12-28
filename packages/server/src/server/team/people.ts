import { db } from '../platform/db.ts'

export const roster = <A extends string = 'person'>(alias?: A) => db.selectFrom('member as m').innerJoin('account as a', 'a.id', 'm.account_id')
  .select(['m.id', 'm.account_id', 'm.role', 'm.created_at', 'm.removed_at', 'a.email', 'a.name', 'a.picture'])
  .as((alias ?? 'person') as A)

export const personName = async ({ id, email }: { id: string; email: string }): Promise<string> =>
  (await db.selectFrom(roster()).select('name').where('id', '=', id).executeTakeFirst())?.name || email
