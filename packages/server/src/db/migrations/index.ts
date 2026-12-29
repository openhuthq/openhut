import { sql } from 'kysely'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { recreateHeadlessComputers } from './001-recreate-headless-computers.ts'
import { mainReports } from './003-main-reports.ts'
import { answersInMain } from './004-answers-in-main.ts'
import { appsToConnections } from './005-apps-to-connections.ts'
import { appsWithoutABot } from './006-apps-without-a-bot.ts'
import { connectionNames } from './007-connection-names.ts'
import { followDefaultSoul } from './002-follow-default-soul.ts'

export type Migration = { id: string; run(): Promise<void> }

export const MIGRATIONS: Migration[] = [
  recreateHeadlessComputers,
  followDefaultSoul,
  mainReports,
  answersInMain,
  appsToConnections,
  appsWithoutABot,
  connectionNames,
]

export async function runMigrations(list: Migration[] = MIGRATIONS): Promise<void> {
  await orgScope.everywhere(async () => {
    await sql`create table if not exists migration (id text primary key, ran_at timestamptz not null default now())`.execute(db)
    const done = new Set((await db.selectFrom('migration').select('id').execute()).map((row) => row.id))
    for (const migration of list) {
      if (done.has(migration.id)) continue
      await migration.run()
      await db.insertInto('migration').values({ id: migration.id }).onConflict((oc) => oc.doNothing()).execute()
      log.info({ event: 'migration.ran', id: migration.id })
    }
  })
}
