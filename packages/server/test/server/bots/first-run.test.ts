import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { botService, defaultModel } from '../../../src/server/bots/bot-service.ts'
import { config } from '../../../src/server/platform/config.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { addPeople } from '../people.ts'
import { fakeAgentd } from './signed-in.ts'

fakeAgentd()
await migrate()
const actor = { id: 'usr_seedownr', email: 'seed@example.com', role: 'owner' as const }
await addPeople(actor)
const agents = () => db.selectFrom('agent').select(['name', 'model']).execute()

test('a new install starts empty and a deleted bot stays deleted', async () => {
  assert.equal(defaultModel(), 'claude:sonnet')
  await botService.boot()
  assert.deepEqual(await agents(), [])
  const bot = await botService.create({ actor, name: 'Ops' })
  await botService.delete({ actor, id: bot.id })
  await botService.sync()
  assert.deepEqual(await agents(), [])
})

test('connecting a model completes Cloud setup without a bot and preserves later choices', async (t) => {
  const { cloud, modelMode } = config
  Object.assign(config, { cloud: 'https://example.test', modelMode: 'claude' })
  t.after(() => { Object.assign(config, { cloud, modelMode }) })
  const needsModel = async () => (await db.selectFrom('org').select('needs_model').where('id', '=', orgScope.current()).executeTakeFirstOrThrow()).needs_model
  await db.updateTable('org').set({ needs_model: true }).where('id', '=', orgScope.current()).execute()
  await botService.adoptPlan({})
  assert.equal(await needsModel(), true)
  await settings.setCodexTokens({ accessToken: 'test', refreshToken: 'test' })
  await botService.adoptPlan({})
  assert.equal(await needsModel(), false)
  assert.deepEqual(await agents(), [])
  const bot = await botService.create({ actor, name: 'Sales' })
  assert.equal(bot.model, 'codex:gpt-6.3-astra')
  await settings.setSeatToken('test')
  await botService.adoptPlan({})
  assert.equal(defaultModel(), 'claude:sonnet')
  assert.deepEqual(await agents(), [{ name: 'Sales', model: bot.model }])
})
