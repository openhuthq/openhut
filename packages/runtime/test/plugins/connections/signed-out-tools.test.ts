import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { mcp } from '../../../src/server/integrations/mcp/mcp.ts'

const EXPIRED = 'The sign-in to mcp.posthog.com expired or was revoked. Press Reconnect on its page.'
mock.method(mcp, 'connector', () => ({ tools: async () => { throw new Error(EXPIRED) }, call: async () => ({ text: '', isError: true }) }))
const { connectionService } = await import('../../../src/plugins/connections/connection-service.ts')
const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { seal } = await import('../../../src/server/platform/secrets.ts')
const { fakeAgentd } = await import('../../server/agents/signed-in.ts')
const { addPeople } = await import('../../server/people.ts')

fakeAgentd()
await migrate()
await addPeople({ id: 'usr_soowner', email: 'so@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_soagent', name: 'QA', owner_id: 'usr_soowner', instructions: '#', model: 'claude:sonnet', net: 75, channel_key: seal('k'.repeat(48)), awake: false }).execute()
await db.insertInto('connection').values({ id: 'cn_sophog0001', kind: 'posthog', name: 'PostHog', owner_id: 'usr_soowner', config: seal('{}'), sign_in: true }).execute()
await db.insertInto('connection_access').values({ id: 'gr_sophog01', connection_id: 'cn_sophog0001', agent_id: 'ag_soagent', created_at: new Date() }).execute()

const owner = { id: 'usr_soowner', email: 'so@example.com', role: 'owner' as const }
const agent = { id: 'ag_soagent', owner_id: 'usr_soowner' }

test('an expired sign-in that hides an app\'s tools shows as signed out and tells the agent to ask for Reconnect', async () => {
  assert.equal((await connectionService.get({ actor: owner, id: 'cn_sophog0001' })).status, 'connected')
  assert.deepEqual(await connectionService.tools({ agent }), [])
  await connectionService.tools({ agent })
  assert.equal((await connectionService.get({ actor: owner, id: 'cn_sophog0001' })).status, 'signed_out')
  assert.equal((await db.selectFrom('tool_call').select('id').where('connection_id', '=', 'cn_sophog0001').execute()).length, 1, 'flagged once, not every turn')
  assert.match((await connectionService.unreachable({ agent })).join('\n'), /PostHog \[cn_sophog0001\]: signed out.*Reconnect/)
})
