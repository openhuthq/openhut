import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists github_intro (agent_id text not null references agent(id) on delete cascade, thread text not null, primary key (agent_id, thread))`.execute(db)
}
