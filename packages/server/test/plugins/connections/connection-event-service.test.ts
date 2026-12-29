import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectionEventService } from '../../../src/plugins/connections/connection-event-service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople({ id: 'usr_evowner', email: 'ev@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_evagent1', name: 'Twitter', owner_id: 'usr_evowner', instructions: '#', model: 'codex:gpt', net: 76, channel_key: seal('k'.repeat(48)) }).execute()

test('a bot’s activity lists what it did, not its requests to the model', async () => {
  const call = (tool: string) => ({ agent_id: 'ag_evagent1', connection_id: null, tool, reason: 'aborted', outcome: 'failed' as const, ms: 1 })
  await db.insertInto('tool_call').values(['api.openai.com GET /v1/files', 'github push to acme/site', 'codex POST /responses', 'anthropic POST /v1/messages'].map(call)).execute()
  const { data } = await connectionEventService.list({ actor: { id: 'usr_evowner', email: 'ev@example.com', role: 'owner' }, query: { agentId: 'ag_evagent1' } })
  assert.deepEqual(data.map(({ tool }) => tool), ['github push to acme/site', 'api.openai.com GET /v1/files'])
})
