import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { defaultModel } from '../../../src/server/agents/agent-service.ts'
import { seed } from '../../../src/server/agents/seed.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_seedownr', email: 'seed@example.com', role: 'owner' })

test('self-hosted agents default to Claude; with OpenHut credits they default to the credits model', async () => {
  assert.equal(defaultModel(), 'claude:sonnet')
  await settings.setProviderLabel('openrouter', 'OpenHut credits')
  assert.equal(defaultModel(), 'openrouter:deepseek/deepseek-v4.1-flash')
})

test('the Chief of Staff is made at boot, before this computer\'s agents can run, on the default model', async () => {
  const started = Date.now()
  await seed.run()
  assert.ok(Date.now() - started < 5_000)
  const row = await db.selectFrom('agent').select(['model', 'web_browser']).where('id', '=', EGGHEAD.id).executeTakeFirstOrThrow()
  assert.deepEqual([row.model, row.web_browser], ['openrouter:deepseek/deepseek-v4.1-flash', false])
})
