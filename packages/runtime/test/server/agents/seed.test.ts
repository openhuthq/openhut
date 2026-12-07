import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { recordsService } from '../../../src/server/platform/records.ts'
import { agentService, defaultModel } from '../../../src/server/agents/agent-service.ts'
import { seed } from '../../../src/server/agents/seed.ts'
import { HOME } from '../../../src/server/team/home.ts'

await migrate()
await db.insertInto('person').values({ id: 'usr_seedownr', email: 'seed@example.com', role: 'owner' }).execute()

test('self-hosted agents default to Claude; with OpenHut credits they default to the credits model', async () => {
  assert.equal(defaultModel(), 'claude:sonnet')
  await settings.setProviderLabel('openrouter', 'OpenHut credits')
  assert.equal(defaultModel(), 'openrouter:deepseek/deepseek-v4.1-flash')
})

test('Hut is made at boot, before this computer\'s agents can run, on the default model', async () => {
  const started = Date.now()
  await seed.run()
  assert.ok(Date.now() - started < 5_000)
  const control = (await recordsService.list({ collection: 'control', workspace: HOME, parent: EGGHEAD.id }))[0]?.value as { model: string; browser: boolean }
  assert.deepEqual([control.model, control.browser], ['openrouter:deepseek/deepseek-v4.1-flash', false])
})

test('Hut can\'t be deleted, and comes back if its record goes missing', async () => {
  const owner = await db.selectFrom('person').select(['id', 'email', 'role']).where('role', '=', 'owner').executeTakeFirstOrThrow()
  await assert.rejects(agentService.delete({ actor: owner, id: EGGHEAD.id }), /can't be deleted/)
  await recordsService.remove({ collection: 'agent', workspace: HOME, id: EGGHEAD.id })
  await seed.run()
  assert.equal(((await recordsService.get({ collection: 'agent', workspace: HOME, id: EGGHEAD.id }))?.value as { name?: string } | undefined)?.name, EGGHEAD.name)
})

test('a Hut still on an old default gets the new one at boot; an edited one keeps its text', async () => {
  const old = '# Chief of Staff\n\nKnows the team and passes work to the right agent.\n\nWhen someone asks for work, look at your team list, pick the agent whose job it is, and tag it in the thread: "@CI Fixer ...". Say in one line why you picked it. If nobody owns it, offer to set up an agent. Don\'t do the work yourself; stay quiet once it\'s handed off.'
  const record = { name: 'Chief of Staff', autoArchiveDays: 1, createdAt: new Date().toISOString() }
  await recordsService.put({ collection: 'agent', id: 'ag_seedold', workspace: HOME, personal: false, value: { ...record, instructions: old } })
  await seed.upgrade()
  assert.equal(((await recordsService.get({ collection: 'agent', workspace: HOME, id: 'ag_seedold' }))?.value as { instructions?: string } | undefined)?.instructions, EGGHEAD.instructions)
  await recordsService.put({ collection: 'agent', id: 'ag_seedold', workspace: HOME, personal: false, value: { ...record, instructions: 'Ours.' } })
  await seed.upgrade()
  assert.equal(((await recordsService.get({ collection: 'agent', workspace: HOME, id: 'ag_seedold' }))?.value as { instructions?: string } | undefined)?.instructions, 'Ours.')
})
