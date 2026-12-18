import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { accessOf, isPinned, replyOrder, sidebarOrder } from '../../../src/app/layout/sidebar-order.ts'

test('whole team access takes precedence over a saved list of people', () => {
  assert.equal(accessOf({ shared: false, people: [] }), 'Private')
  assert.equal(accessOf({ shared: false, people: ['sam@example.com'] }), 'Specific people')
  assert.equal(accessOf({ shared: true, people: ['sam@example.com'] }), 'Whole team')
})

test('the sidebar and shortcuts keep Hut and pins first, then preserve creation order within each access level', () => {
  const privateAgent = { profile: null, featured: false, shared: false, people: [] }
  const team = { ...privateAgent, shared: true }
  const created = [
    { agent: { ...team, id: 'team' } },
    { agent: { ...privateAgent, id: 'older' } },
    { agent: { ...team, featured: true, id: 'pin' } },
    { agent: { ...privateAgent, people: ['sam@example.com'], id: 'picked' } },
    { agent: { ...team, profile: EGGHEAD.profile, id: 'hut' } },
    { agent: { ...privateAgent, id: 'newer' } },
  ]
  const ordered = sidebarOrder(created)
  assert.deepEqual(ordered.map(({ agent }) => agent.id), ['hut', 'pin', 'older', 'newer', 'picked', 'team'])
  assert.deepEqual(ordered.filter(isPinned).map(({ agent }) => agent.id), ['hut', 'pin'])
})

test('the sidebar keeps pins in place and puts the agent that replied last first, then the rest in their old order', () => {
  const agent = { profile: null, featured: false, shared: false, people: [] }
  const reply = (agentId: string, at: string) => ({ agentId, at })
  const contacts = [
    { agent: { ...agent, featured: true, id: 'pin' }, threads: [{ ends: [reply('pin', '2026-12-18T12:00:00Z')] }] },
    { agent: { ...agent, id: 'quiet' }, threads: [] },
    { agent: { ...agent, id: 'asked' }, main: { updatedAt: '2026-12-18T13:00:00Z', ends: [] }, threads: [{ ends: [reply('other', '2026-12-18T11:00:00Z')] }] },
    { agent: { ...agent, id: 'older' }, threads: [{ ends: [reply('older', '2026-12-18T09:00:00Z')] }] },
    { agent: { ...agent, id: 'newer' }, main: { ends: [reply('newer', '2026-12-18T10:00:00Z')] }, threads: [] },
  ]
  assert.deepEqual(replyOrder(contacts).map(({ agent }) => agent.id), ['pin', 'newer', 'older', 'quiet', 'asked'])
})
