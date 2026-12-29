import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectionNames } from '../../../src/db/migrations/007-connection-names.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'

test('a GitHub connection is called GitHub, not our app’s name, and no name is a raw kind', async () => {
  await migrate()
  await addPeople({ id: 'usr_maya', email: 'maya@example.com', role: 'owner' })
  for (const [id, kind, name] of [['cn_1', 'github', 'OpenHut Cloud'], ['cn_2', 'google_search', 'google_search'], ['cn_3', 'mcp', 'Ops tools']] as const) {
    await db.insertInto('connection').values({ id, kind, name, owner_id: 'usr_maya', config: seal('{}') }).execute()
  }
  await connectionNames.run()
  const names = await db.selectFrom('connection').select('name').orderBy('id').execute()
  assert.deepEqual(names.map(({ name }) => name), ['GitHub', 'Google Search', 'Ops tools'])
})
