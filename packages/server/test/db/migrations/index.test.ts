import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { runMigrations } from '../../../src/db/migrations/index.ts'

test('runMigrations executes each migration once and records it in the migration table', async () => {
  await migrate()
  let runs = 0
  const list = [{ id: 'test-once-migration', run: async () => { runs++ } }]
  await runMigrations(list)
  await runMigrations(list)
  assert.equal(runs, 1)
  const row = await db.selectFrom('migration').select('id').where('id', '=', 'test-once-migration').executeTakeFirst()
  assert.equal(row?.id, 'test-once-migration')
})
