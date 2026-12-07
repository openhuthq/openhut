import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const DB = new URL('../../../src/server/platform/db.ts', import.meta.url).pathname
const FIXTURE = new URL('./fixtures/pglite-0.6.1160.tar.gz', import.meta.url).pathname
const PROBE = `const { migrate, pglite } = await import(${JSON.stringify(DB)}); try { await migrate() } catch {} await pglite.close(); process.exit(0)`

function oldInstall(): { data: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'openhut-upgrade-'))
  copyFileSync(FIXTURE, join(dir, 'pglite-template.tar.gz'))
  mkdirSync(join(dir, 'app'))
  return { dir, data: join(dir, 'app') }
}

function boot({ dir, data }: { dir: string; data: string }): void {
  execFileSync(process.execPath, ['--input-type=module', '-e', PROBE], {
    env: { ...process.env, OPENHUT_DATA: data, OPENHUT_INSTALL_DIR: dir, AGENTD_DATA: join(dir, 'agentd') }, stdio: 'ignore',
  })
}

async function rows({ data, query }: { data: string; query: string }): Promise<unknown[]> {
  const pglite = await PGlite.create(join(data, 'pglite'))
  try { return (await pglite.query(query)).rows } finally { await pglite.close() }
}

test('a 0.6.1160 database upgrades in place: people, agents, threads and webhooks carry over, and a backup is kept', async () => {
  const install = oldInstall()
  const old = await PGlite.create(join(install.data, 'pglite'), { loadDataDir: new Blob([readFileSync(FIXTURE)]) })
  await old.exec(`insert into connection_event (id, agent_id, tool, reason, outcome, ms) values (41, 'ag_gwbpjiru', 'github_get_pr', '', 'allowed', 1)`)
  await old.close()
  boot(install)
  const pglite = await PGlite.create(join(install.data, 'pglite'))
  await pglite.exec(`insert into tool_call (agent_id, tool, reason, outcome, ms) values ('ag_gwbpjiru', 'github_get_pr', '', 'allowed', 1)`)
  assert.deepEqual((await pglite.query('select id from tool_call order by id')).rows, [{ id: 41 }, { id: 42 }])
  await pglite.close()
  assert.deepEqual(await rows({ data: install.data, query: `select email, role from account join member on member.account_id = account.id` }), [{ email: 'owner@example.com', role: 'owner' }])
  assert.deepEqual((await rows({ data: install.data, query: 'select name from agent order by name' })).map((row) => (row as { name: string }).name), ['Chief of Staff', 'Growth', 'Ops', 'Support'])
  assert.equal((await rows({ data: install.data, query: 'select 1 from thread' })).length, 2)
  assert.equal((await rows({ data: install.data, query: 'select 1 from webhook join delivery on delivery.webhook_id = webhook.id' })).length, 1)
  assert.equal((await rows({ data: install.data, query: `select 1 from setting where name = 'auth_secret' and value like 'c0f394%'` })).length, 1)
  assert.equal((await rows({ data: install.data, query: `select 1 from information_schema.schemata where schema_name = 'legacy'` })).length, 0)
  assert.equal(readdirSync(join(install.data, 'backups')).length, 1)
})

test('an upgrade that fails puts the old database back as it was', async () => {
  const install = oldInstall()
  const pglite = await PGlite.create(join(install.data, 'pglite'), { loadDataDir: new Blob([readFileSync(FIXTURE)]) })
  await pglite.exec('alter table task drop column steps')
  await pglite.close()
  boot(install)
  assert.equal((await rows({ data: install.data, query: 'select 1 from record' })).length, 11)
  assert.equal((await rows({ data: install.data, query: `select 1 from information_schema.tables where table_name = 'install_setting' and table_schema = 'public'` })).length, 1)
  assert.equal(existsSync(join(install.data, 'pglite.version')), false)
})
