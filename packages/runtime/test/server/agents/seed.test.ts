import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { agentService, defaultModel } from '../../../src/server/agents/agent-service.ts'
import { roster } from '../../../src/server/team/people.ts'
import { seed } from '../../../src/server/agents/seed.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_seedownr', email: 'seed@example.com', role: 'owner' })

test('agents default to Claude until someone picks a default model', () => {
  assert.equal(defaultModel(), 'claude:sonnet')
})

test('Hut is made at boot, before this computer\'s agents can run, on the default model', async () => {
  const started = Date.now()
  await seed.run()
  assert.ok(Date.now() - started < 5_000)
  const row = await db.selectFrom('agent').select(['model', 'web_browser']).where('id', '=', EGGHEAD.id).executeTakeFirstOrThrow()
  assert.deepEqual([row.model, row.web_browser], ['claude:sonnet', false])
})

test('Hut can\'t be deleted, and comes back if its row goes missing', async () => {
  const owner = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('role', '=', 'owner').executeTakeFirstOrThrow()
  await assert.rejects(agentService.delete({ actor: owner, id: EGGHEAD.id }), /can't be deleted/)
  await db.deleteFrom('agent').where('id', '=', EGGHEAD.id).execute()
  await seed.run()
  assert.equal((await db.selectFrom('agent').select('name').where('id', '=', EGGHEAD.id).executeTakeFirst())?.name, EGGHEAD.name)
})

test('a Cloud team adopts its connected model without overwriting a working agent', async (t) => {
  const { config } = await import('../../../src/server/platform/config.ts')
  const { settings } = await import('../../../src/server/platform/settings.ts')
  const { orgScope } = await import('../../../src/server/platform/org-scope.ts')
  const { cloud, modelMode } = config
  Object.assign(config, { cloud: 'https://example.test', modelMode: 'claude' })
  t.after(() => { Object.assign(config, { cloud, modelMode }) })
  const model = async () => (await db.selectFrom('agent').select('model').where('id', '=', EGGHEAD.id).executeTakeFirstOrThrow()).model
  await db.updateTable('org').set({ needs_model: true }).where('id', '=', orgScope.current()).execute()
  await agentService.adoptPlan({})
  assert.equal(await model(), 'claude:sonnet')
  await settings.setCodexTokens({ accessToken: 'test', refreshToken: 'test' })
  await agentService.adoptPlan({})
  assert.equal(defaultModel(), 'codex:gpt-6.3-astra')
  assert.equal(await model(), defaultModel())
  assert.equal((await db.selectFrom('org').select('needs_model').where('id', '=', orgScope.current()).executeTakeFirstOrThrow()).needs_model, false)
  await settings.setSeatToken('test')
  await agentService.adoptPlan({})
  assert.equal(defaultModel(), 'claude:sonnet')
  assert.equal(await model(), 'codex:gpt-6.3-astra')
})
