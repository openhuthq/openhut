import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sql } from 'kysely'
import { appsWithoutABot } from '../../../src/db/migrations/006-apps-without-a-bot.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'

test('apps from before get their bot’s owner, and an app whose bot is gone keeps its page', async () => {
  await migrate()
  await addPeople({ id: 'usr_maya', email: 'maya@example.com', role: 'owner' })
  await db.insertInto('agent').values({ id: 'ag_ops', name: 'Ops', owner_id: 'usr_maya', instructions: '#', model: 'sonnet', net: 120, channel_key: seal('k'.repeat(48)) }).execute()
  await sql`alter table artifact drop constraint artifact_agent_id_fkey, alter column agent_id set not null`.execute(db)
  await sql`alter table team_app alter column artifact set not null`.execute(db)
  for (const [n, bot] of [['1', 'ag_ops'], ['2', 'ag_gone']] as const) {
    await sql`insert into artifact (id, agent_id, title, created_by) values (${'art_' + n}, ${bot}, 'Page', ${bot})`.execute(db)
    await sql`insert into team_app (id, bot, artifact, title, slug, version, html, release, viewers, resources) values (${'app_' + n}, ${bot}, ${'art_' + n}, 'Page', ${'page-' + n}, 1, '', 'rev', '{}', '{}')`.execute(db)
  }
  await appsWithoutABot.run()
  await appsWithoutABot.run()
  assert.deepEqual(await db.selectFrom('team_app').select(['id', 'bot', 'owner', 'artifact']).orderBy('id').execute(), [
    { id: 'app_1', bot: 'ag_ops', owner: 'usr_maya', artifact: 'art_1' },
    { id: 'app_2', bot: '', owner: null, artifact: 'art_2' },
  ])
  await db.deleteFrom('agent').where('id', '=', 'ag_ops').execute()
  assert.deepEqual(await db.selectFrom('artifact').select('agent_id').orderBy('id').execute(), [{ agent_id: null }, { agent_id: null }])
})
