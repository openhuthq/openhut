import { db } from '../../src/server/platform/db.ts'

type Row = { id: string; email: string; role: 'owner' | 'admin' | 'member'; name?: string; removed_at?: Date | null; picture?: string | null; pass?: string | null }

export async function addPeople(rows: Row | Row[]): Promise<void> {
  for (const row of [rows].flat()) {
    const fields = { name: row.name ?? '', pass: row.pass ?? null, picture: row.picture ?? null }
    const account = await db.insertInto('account').values({ id: `acc_${row.id}`, email: row.email, ...fields })
      .onConflict((oc) => oc.column('email').doUpdateSet(fields)).returning('id').executeTakeFirstOrThrow()
    await db.insertInto('member').values({ id: row.id, account_id: account.id, role: row.role, removed_at: row.removed_at ?? null }).onConflict((oc) => oc.column('id').doNothing()).execute()
  }
}
