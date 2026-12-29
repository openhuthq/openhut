import { sql } from 'kysely'
import { CONNECTION_TITLES } from '@openhut/common/connections/connection.ts'
import { db } from '../../server/platform/db.ts'
import type { Migration } from './index.ts'

export const connectionNames: Migration = {
  id: '007-connection-names',
  async run() {
    await sql`update connection set name = ${CONNECTION_TITLES.github} where kind = 'github'`.execute(db)
    await sql`update connection set name = ${CONNECTION_TITLES.google_search} where kind = 'google_search' and name = kind`.execute(db)
  },
}
