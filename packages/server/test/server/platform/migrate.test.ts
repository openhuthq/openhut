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

test('retired providers disappear at boot and the team keeps its own OpenRouter key', async () => {
  await migrate()
  const { settings } = await import('../../../src/server/platform/settings.ts')
  const { orgScope } = await import('../../../src/server/platform/org-scope.ts')
  await exec(`insert into org (id, slug) values ('org_credits', 'credits'), ('org_labelled', 'labelled'), ('org_ownkey', 'ownkey'), ('org_plan', 'plan') on conflict do nothing;
    insert into setting (org_id, name, value) values
      ('org_credits', 'provider_key_credits', 'x'), ('org_credits', 'provider_models_credits', '{}'), ('org_credits', 'provider_label_credits', 'OpenHut Credits'),
      ('org_credits', 'default_model', 'credits:deepseek/deepseek-v4.1-flash'), ('org_credits', 'voice_provider', 'credits'), ('org_credits', 'credits_key', 'h1'),
      ('org_labelled', 'provider_key_openrouter', 'x'), ('org_labelled', 'provider_label_openrouter', 'OpenHut credits'), ('org_labelled', 'default_model', 'openrouter:a/b'),
      ('org_plan', 'codex_tokens', 'x'),
      ('org_ownkey', 'provider_models_openrouter', '{"models":[{"id":"a/b","on":true}]}'),
      ('org_ownkey', 'provider_key_openrouter', 'x'), ('org_ownkey', 'default_model', 'openrouter:a/b'), ('org_ownkey', 'voice_provider', 'openrouter');
    insert into account (id, email) values ('acc_credits', 'credits@example.com');
    insert into member (org_id, id, account_id, role) values ('org_credits', 'usr_x', 'acc_credits', 'owner');
    insert into agent (org_id, id, name, owner_id, instructions, model, net, channel_key) values
      ('org_credits', 'ag_credits1', 'A', 'usr_x', '#', 'credits:deepseek/deepseek-v4.1-flash', 201, 'k'),
      ('org_labelled', 'ag_labelled', 'B', 'usr_x', '#', 'openrouter:a/b', 202, 'k'),
      ('org_ownkey', 'ag_ownkey01', 'C', 'usr_x', '#', 'openrouter:a/b', 203, 'k'),
      ('org_ownkey', 'ag_router', 'D', 'usr_x', '#', 'credits:a/b', 204, 'k'),
      ('org_plan', 'ag_plan', 'E', 'usr_x', '#', 'credits:a/b', 205, 'k')`)
  await migrate()
  await migrate()
  const models = (await query<{ id: string; model: string }>(`select id, model from agent where id in ('ag_credits1', 'ag_labelled', 'ag_ownkey01', 'ag_plan', 'ag_router') order by id`)).rows
  assert.deepEqual(models.map((row) => row.model), ['claude:sonnet', 'claude:sonnet', 'openrouter:a/b', 'codex:gpt-6.3-astra', 'openrouter:a/b'])
  const names = async (org: string) => (await query<{ name: string }>(`select name from setting where org_id = $1 order by name`, [org])).rows.map((row) => row.name)
  assert.deepEqual(await names('org_credits'), ['credits_key'])
  assert.deepEqual(await names('org_labelled'), [])
  assert.deepEqual(await names('org_ownkey'), ['default_model', 'provider_key_openrouter', 'provider_models_openrouter', 'voice_provider'])
  assert.equal(orgScope.run('org_credits', () => settings.defaultModel()), undefined)
  assert.equal((await query<{ value: string }>(`select value from setting where org_id = 'org_credits' and name = 'credits_key'`)).rows[0]?.value, 'h1')
})

test('bots and settings on OpenRouter\'s Opus 5.5 move to Opus 5.6 at boot', async () => {
  await migrate()
  await exec(`insert into org (id, slug) values ('org_opus', 'opus') on conflict do nothing;
    insert into setting (org_id, name, value) values ('org_opus', 'default_model', 'openrouter:anthropic/claude-opus-5.5'),
      ('org_opus', 'provider_models_openrouter', '{"models":[{"id":"anthropic/claude-opus-5.5","on":true}]}');
    insert into agent (org_id, id, name, owner_id, instructions, model, net, channel_key) values
      ('org_opus', 'ag_opus', 'O', 'usr_x', '#', 'openrouter:anthropic/claude-opus-5.5', 206, 'k')`)
  await migrate()
  await migrate()
  assert.equal((await query<{ model: string }>(`select model from agent where id = 'ag_opus'`)).rows[0]?.model, 'openrouter:anthropic/claude-opus-5.6')
  const values = (await query<{ value: string }>(`select value from setting where org_id = 'org_opus' order by name`)).rows.map((row) => row.value)
  assert.deepEqual(values, ['openrouter:anthropic/claude-opus-5.6', '{"models":[{"id":"anthropic/claude-opus-5.6","on":true}]}'])
})

test('uploaded pictures leave bots and templates at boot, drawn faces stay', async () => {
  await migrate()
  await exec(`insert into org (id, slug) values ('org_faces', 'faces') on conflict do nothing;
    insert into agent (org_id, id, name, owner_id, instructions, model, net, channel_key, face) values
      ('org_faces', 'ag_photo', 'P', 'usr_x', '#', 'claude:sonnet', 207, 'k', 'data:image/png;base64,AA'),
      ('org_faces', 'ag_drawn', 'D', 'usr_x', '#', 'claude:sonnet', 208, 'k', '{"seed":"a"}');
    insert into avatar (org_id, agent_id, platform, sha256, png) values ('org_faces', 'ag_photo', 'github', 'a', 'AA'), ('org_faces', 'ag_drawn', 'github', 'b', 'AA');
    insert into template (org_id, id, agent_id, name, face, summary, instructions, shared_by) values ('org_faces', 'tpl_photo', 'ag_photo', 'P', 'data:image/png;base64,AA', '', '#', 'x')`)
  await migrate()
  assert.deepEqual((await query(`select id, face from agent where org_id = 'org_faces' order by id`)).rows, [{ id: 'ag_drawn', face: '{"seed":"a"}' }, { id: 'ag_photo', face: null }])
  assert.deepEqual((await query(`select agent_id from avatar where org_id = 'org_faces'`)).rows, [{ agent_id: 'ag_drawn' }])
  assert.deepEqual((await query(`select face from template where org_id = 'org_faces'`)).rows, [{ face: null }])
})
