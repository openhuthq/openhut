import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { acpSessions } from '../../src/harnesses/acp-sessions.ts'
import { agentd } from '../../src/server/platform/agentd.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { seal } from '../../src/server/platform/secrets.ts'
import { addPeople } from '../server/people.ts'

await migrate()
await addPeople({ id: 'usr_acpsess0', email: 'acp@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_acpsess0', name: 'Acp', owner_id: 'usr_acpsess0', instructions: '#', model: 'claude:sonnet', net: 31, channel_key: seal('k'.repeat(32)) }).execute()
const asked: string[] = []
mock.method(agentd, 'acpSession', async ({ key }: { key: string }) => { asked.push(key); return { session: key === 'th_old' ? 'sess-legacy' : null } })

test('an old mapping is imported once from the agent\'s conf, then read from the database', async () => {
  assert.equal(await acpSessions.get({ agentId: 'ag_acpsess0', harness: 'claude-code', key: 'th_old' }), 'sess-legacy')
  assert.equal(await acpSessions.get({ agentId: 'ag_acpsess0', harness: 'claude-code', key: 'th_old' }), 'sess-legacy')
  assert.deepEqual(asked, ['th_old'])
})

test('each harness keeps its own session for a key, and a new one replaces the old', async () => {
  await acpSessions.set({ agentId: 'ag_acpsess0', harness: 'claude-code', key: 'th_a', session: 'cc-1' })
  await acpSessions.set({ agentId: 'ag_acpsess0', harness: 'codex', key: 'th_a', session: 'cx-1' })
  await acpSessions.set({ agentId: 'ag_acpsess0', harness: 'claude-code', key: 'th_a', session: 'cc-2' })
  assert.equal(await acpSessions.get({ agentId: 'ag_acpsess0', harness: 'claude-code', key: 'th_a' }), 'cc-2')
  assert.equal(await acpSessions.get({ agentId: 'ag_acpsess0', harness: 'codex', key: 'th_a' }), 'cx-1')
})
