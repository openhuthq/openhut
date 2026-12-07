import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { agentService, defaultModel } from '../../../src/server/agents/agent-service.ts'
import { roster } from '../../../src/server/team/people.ts'
import { seed } from '../../../src/server/agents/seed.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_seedownr', email: 'seed@example.com', role: 'owner' })

test('self-hosted agents default to Claude; with OpenHut credits they default to the credits model', async () => {
  assert.equal(defaultModel(), 'claude:sonnet')
  await settings.setProviderLabel('openrouter', 'OpenHut credits')
  assert.equal(defaultModel(), 'openrouter:deepseek/deepseek-v4.1-flash')
})

test('Hut is made at boot, before this computer\'s agents can run, on the default model', async () => {
  const started = Date.now()
  await seed.run()
  assert.ok(Date.now() - started < 5_000)
  const row = await db.selectFrom('agent').select(['model', 'web_browser']).where('id', '=', EGGHEAD.id).executeTakeFirstOrThrow()
  assert.deepEqual([row.model, row.web_browser], ['openrouter:deepseek/deepseek-v4.1-flash', false])
})

test('a Hut still named Chief of Staff, the old default, is renamed Hut; a name someone chose stays', async () => {
  const owner = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('role', '=', 'owner').executeTakeFirstOrThrow()
  await agentService.update({ actor: owner, id: EGGHEAD.id, patch: { name: 'Chief of Staff' } })
  await seed.run()
  assert.equal((await agentService.find({ id: EGGHEAD.id })).value.name, 'Hut')
  await agentService.update({ actor: owner, id: EGGHEAD.id, patch: { name: 'Jarvis' } })
  await seed.run()
  assert.equal((await agentService.find({ id: EGGHEAD.id })).value.name, 'Jarvis')
  await agentService.update({ actor: owner, id: EGGHEAD.id, patch: { name: 'Hut' } })
})

test('Hut can\'t be deleted, and comes back if its row goes missing', async () => {
  const owner = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('role', '=', 'owner').executeTakeFirstOrThrow()
  await assert.rejects(agentService.delete({ actor: owner, id: EGGHEAD.id }), /can't be deleted/)
  await db.deleteFrom('agent').where('id', '=', EGGHEAD.id).execute()
  await seed.run()
  assert.equal((await db.selectFrom('agent').select('name').where('id', '=', EGGHEAD.id).executeTakeFirst())?.name, EGGHEAD.name)
})
