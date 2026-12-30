import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { config } from '../../../src/server/platform/config.ts'
import { exec, migrate, query, store } from '../../../src/server/platform/db.ts'
import { upgrade } from '../../../src/server/platform/upgrade.ts'

const columns = async (table: string) => (await query<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`, [table])).rows.map((row) => row.column_name)

test('a column a server\'s existing table lacks is added at boot, with its default', async () => {
  await migrate()
  await exec(`insert into org (id, slug) values ('org_migrate', 'migrate') on conflict do nothing`)
  await exec('alter table thread drop column archived_at; alter table org drop column name')
  await migrate()
  assert.ok((await columns('thread')).includes('archived_at'))
  assert.equal((await query<{ name: string }>(`select name from org where id = 'org_migrate'`)).rows[0]?.name, '')
  assert.equal((await query(`select 1 from information_schema.schemata where schema_name = 'wanted'`)).rows.length, 0)
  assert.equal((await query(`select 1 from setting where name = 'auth_secret'`)).rows.length, 1)
})

test('openhut backup saves the database and the loop\'s conversations under the running build', { skip: store.kind !== 'pglite' }, async () => {
  assert.ok(store.kind === 'pglite')
  const loop = new DatabaseSync(join(config.dataDir, 'loop.sqlite'))
  loop.exec("create table if not exists turn (id text); insert into turn values ('t1')")
  const file = await upgrade.save({ pglite: store.pglite, build: config.build })
  const copy = new DatabaseSync(join(config.dataDir, 'backups', `loop-${config.build}.sqlite`))
  assert.deepEqual(copy.prepare('select id from turn').all().map((row) => row.id), ['t1'])
  copy.close()
  loop.close()
  assert.equal(file, join(config.dataDir, 'backups', `pglite-${config.build}.tar.gz`))
  assert.ok(existsSync(file))
})
