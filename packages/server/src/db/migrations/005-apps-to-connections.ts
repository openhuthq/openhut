import { sql } from 'kysely'
import { db } from '../../server/platform/db.ts'
import type { Migration } from './index.ts'

export const appsToConnections: Migration = {
  id: '005-apps-to-connections',
  async run() {
    for (const { id, input } of await db.selectFrom('ask').select(['id', 'input']).where('kind', '=', 'connect_app').execute()) {
      const { app, ...rest } = JSON.parse(input) as { app: string }
      await db.updateTable('ask').set({ kind: 'add_connection', input: JSON.stringify({ kind: app, ...rest }) }).where('id', '=', id).execute()
    }
    await sql`alter table template add column if not exists apps text[]`.execute(db)
    await sql`update template set connections = apps where apps is not null`.execute(db)
    await sql`alter table template drop column apps`.execute(db)
  },
}
