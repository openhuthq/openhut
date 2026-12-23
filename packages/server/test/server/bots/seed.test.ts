import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isStarter } from '@openhut/common/asks/ask.ts'
import { FIRST_BOT } from '@openhut/common/bots/first-bot.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { botService, defaultModel } from '../../../src/server/bots/bot-service.ts'
import { roster } from '../../../src/server/team/people.ts'
import { seed } from '../../../src/server/bots/seed.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_seedownr', email: 'seed@example.com', role: 'owner' })

test('bots default to Claude until someone picks a default model', () => {
  assert.equal(defaultModel(), 'claude:sonnet')
})

test('the first bot is made at boot, before this computer\'s bots can run, on the default model', async () => {
  const started = Date.now()
  await seed.run()
  assert.ok(Date.now() - started < 5_000)
  const row = await db.selectFrom('agent').select(['model', 'web_browser']).where('id', '=', FIRST_BOT.id).executeTakeFirstOrThrow()
  assert.deepEqual([row.model, row.web_browser], ['claude:sonnet', false])
})

test('the first bot is an ordinary bot: it can be deleted, and it stays deleted', async () => {
  const owner = await db.selectFrom(roster()).select(['id', 'email', 'role']).where('role', '=', 'owner').executeTakeFirstOrThrow()
  assert.ok(isStarter((await botService.find({ id: FIRST_BOT.id })).value), 'it asks about its job like any new bot')
  await botService.delete({ actor: owner, id: FIRST_BOT.id })
  await seed.run()
  assert.deepEqual(await db.selectFrom('agent').select('id').execute(), [])
})

test('a team from before keeps its Hut: only a job line nobody edited changes, once', async () => {
  const before = async (summary: string) => {
    await db.deleteFrom('setting').where('name', '=', 'first_bot').execute()
    await db.updateTable('agent').set({ summary }).where('id', '=', FIRST_BOT.id).execute()
    await seed.run()
    return (await db.selectFrom('agent').select('summary').where('id', '=', FIRST_BOT.id).executeTakeFirstOrThrow()).summary
  }
  await db.deleteFrom('setting').where('name', '=', 'first_bot').execute()
  await Promise.all([seed.run(), seed.run()])
  assert.equal((await db.selectFrom('agent').select('id').execute()).length, 1)
  await db.updateTable('agent').set({ profile: 'egghead', instructions: 'Ours.' }).where('id', '=', FIRST_BOT.id).execute()
  assert.equal(await before('Answers for the team, asking the right bot.'), 'Helps the team with anything.')
  assert.equal(await before('Runs our standup.'), 'Runs our standup.')
  assert.equal((await botService.find({ id: FIRST_BOT.id })).value.instructions, 'Ours.')
  assert.equal((await db.selectFrom('agent').select('id').execute()).length, 1)
})

test('a Cloud team adopts its connected model without overwriting a working bot', async (t) => {
  const { config } = await import('../../../src/server/platform/config.ts')
  const { settings } = await import('../../../src/server/platform/settings.ts')
  const { orgScope } = await import('../../../src/server/platform/org-scope.ts')
  const { cloud, modelMode } = config
  Object.assign(config, { cloud: 'https://example.test', modelMode: 'claude' })
  t.after(() => { Object.assign(config, { cloud, modelMode }) })
  const model = async () => (await db.selectFrom('agent').select('model').where('id', '=', FIRST_BOT.id).executeTakeFirstOrThrow()).model
  await db.updateTable('org').set({ needs_model: true }).where('id', '=', orgScope.current()).execute()
  await botService.adoptPlan({})
  assert.equal(await model(), 'claude:sonnet')
  await settings.setCodexTokens({ accessToken: 'test', refreshToken: 'test' })
  await botService.adoptPlan({})
  assert.equal(defaultModel(), 'codex:gpt-6.3-astra')
  assert.equal(await model(), defaultModel())
  assert.equal((await db.selectFrom('org').select('needs_model').where('id', '=', orgScope.current()).executeTakeFirstOrThrow()).needs_model, false)
  await settings.setSeatToken('test')
  await botService.adoptPlan({})
  assert.equal(defaultModel(), 'claude:sonnet')
  assert.equal(await model(), 'codex:gpt-6.3-astra')
})
