import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { providers } from '../../../src/server/models/providers/index.ts'
import { consent, requireCredits, serve, subscriptions, threadOwner } from '../../../src/server/models/serve.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { asks } from '../../../src/core/asks.ts'

await migrate()
await db.insertInto('person').values([
  { id: 'usr_servownr', email: 'owner@example.com', role: 'owner' },
  { id: 'usr_servmate', email: 'mate@example.com', role: 'member' },
]).execute()
await db.insertInto('agent').values({ id: 'ag_servagnt', name: 'Server', owner_id: 'usr_servownr', owner: 'owner@example.com', instructions: '#', model: 'sonnet', net: 1, channel_key: seal('k'.repeat(32)) }).execute()
await db.insertInto('chat_thread').values({ id: 'th_servmate', agent_id: 'ag_servagnt', key: 'k1', title: 'Mate', origin: '{}' }).execute()
await db.insertInto('thread_member').values([{ thread_id: 'th_servmate', email: 'mate@example.com', joined_at: new Date(1000) }, { thread_id: 'th_servmate', email: 'owner@example.com', joined_at: new Date(2000) }]).execute()
await db.insertInto('inbox_source').values({ id: 'rt_servrtne', agent_id: 'ag_servagnt', kind: 'schedule', name: 'Digest', origin: '{}', created_by: 'usr_servmate' }).execute()
await db.insertInto('chat_thread').values({ id: 'th_servrtne', agent_id: 'ag_servagnt', key: 'routine:rt_servrtne', title: 'Digest', origin: '{}' }).execute()

test('a thread is owned by who started it, a routine thread by who made the routine, and the main chat by the agent\'s owner', async () => {
  assert.equal(await threadOwner('th_servmate'), 'usr_servmate')
  assert.equal(await threadOwner('th_servrtne'), 'usr_servmate')
  assert.equal(await threadOwner('ag_servagnt'), 'usr_servownr')
})

test('serve tries the thread owner\'s plan, then the team\'s keys, then OpenHut credits', async () => {
  const connected = mock.method(providers.openrouter, 'connected', () => true)
  await subscriptions.set({ personId: 'usr_servmate', provider: 'claude', token: 'sk-ant-oat-mate-token-123456' })
  assert.deepEqual(await serve({ model: 'claude:opus', threadId: 'th_servmate' }), { source: 'subscription', provider: 'claude', personId: 'usr_servmate' })
  assert.deepEqual(await serve({ model: 'openrouter:z-ai/glm-5.3', threadId: 'th_servmate' }), { source: 'organization', provider: 'openrouter' })
  await settings.setProviderLabel('openrouter', 'OpenHut credits')
  assert.deepEqual(await serve({ model: 'openrouter:z-ai/glm-5.3', threadId: 'th_servmate' }), { source: 'credits', provider: 'openrouter', consented: false })
  await consent({ threadId: 'th_servmate', personId: 'usr_servmate' })
  assert.deepEqual(await serve({ model: 'openrouter:z-ai/glm-5.3', threadId: 'th_servmate' }), { source: 'credits', provider: 'openrouter', consented: true })
  await subscriptions.remove({ personId: 'usr_servmate', provider: 'claude' })
  assert.deepEqual(await subscriptions.list({ personId: 'usr_servmate' }), [])
  connected.mock.restore()
})

test('before a turn spends OpenHut credits it raises one Needs you card and refuses, until someone says yes', async () => {
  const turn = mock.method(threadService, 'turnOf', () => ({ threadId: 'ag_servagnt' }))
  const create = mock.method(asks, 'create', async () => 'asked')
  await assert.rejects(requireCredits({ agentId: 'ag_servagnt', provider: 'openrouter' }), { status: 402 })
  assert.equal(create.mock.calls[0]?.arguments[0]?.kind, 'use_credits')
  await consent({ threadId: 'ag_servagnt', personId: 'usr_servownr' })
  await requireCredits({ agentId: 'ag_servagnt', provider: 'openrouter' })
  await requireCredits({ agentId: 'ag_servagnt', provider: 'openai' })
  assert.equal(create.mock.callCount(), 1)
  turn.mock.restore()
  create.mock.restore()
})
