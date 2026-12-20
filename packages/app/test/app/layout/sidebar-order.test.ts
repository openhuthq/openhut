import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EGGHEAD } from '@openhut/common/bots/profiles.ts'
import { accessOf, isPinned, replyOrder, sidebarOrder } from '../../../src/app/layout/sidebar-order.ts'

test('whole team access takes precedence over a saved list of people', () => {
  assert.equal(accessOf({ shared: false, people: [] }), 'Private')
  assert.equal(accessOf({ shared: false, people: ['sam@example.com'] }), 'Specific people')
  assert.equal(accessOf({ shared: true, people: ['sam@example.com'] }), 'Whole team')
})

test('the sidebar and shortcuts keep Hut and pins first, then preserve creation order within each access level', () => {
  const privateBot = { profile: null, featured: false, shared: false, people: [] }
  const team = { ...privateBot, shared: true }
  const created = [
    { agent: { ...team, id: 'team' } },
    { agent: { ...privateBot, id: 'older' } },
    { agent: { ...team, featured: true, id: 'pin' } },
    { agent: { ...privateBot, people: ['sam@example.com'], id: 'picked' } },
    { agent: { ...team, profile: EGGHEAD.profile, id: 'hut' } },
    { agent: { ...privateBot, id: 'newer' } },
  ]
  const ordered = sidebarOrder(created)
  assert.deepEqual(ordered.map(({ agent: bot }) => bot.id), ['hut', 'pin', 'older', 'newer', 'picked', 'team'])
  assert.deepEqual(ordered.filter(isPinned).map(({ agent: bot }) => bot.id), ['hut', 'pin'])
})

test('the sidebar keeps pins in place and puts the bot that replied last first, then the rest in their old order', () => {
  const bot = { profile: null, featured: false, shared: false, people: [] }
  const reply = (botId: string, at: string) => ({ agentId: botId, at })
  const contacts = [
    { agent: { ...bot, featured: true, id: 'pin' }, threads: [{ ends: [reply('pin', '2026-12-18T12:00:00Z')] }] },
    { agent: { ...bot, id: 'quiet' }, threads: [] },
    { agent: { ...bot, id: 'asked' }, main: { updatedAt: '2026-12-18T13:00:00Z', ends: [] }, threads: [{ ends: [reply('other', '2026-12-18T11:00:00Z')] }] },
    { agent: { ...bot, id: 'older' }, threads: [{ ends: [reply('older', '2026-12-18T09:00:00Z')] }] },
    { agent: { ...bot, id: 'newer' }, main: { ends: [reply('newer', '2026-12-18T10:00:00Z')] }, threads: [] },
  ]
  assert.deepEqual(replyOrder(contacts).map(({ agent: bot }) => bot.id), ['pin', 'newer', 'older', 'quiet', 'asked'])
})

test('unanswered bots keep creation order across access groups and list sizes', () => {
  const names = ['J', 'Đặng Thị Ngọc Hân', '王秀英', 'نور الهدى', '👩🏽‍💻 Priya', 'Aleksandra Wiśniewska-Kowalczyk']
  for (const count of [0, 1, 1284]) {
    const contacts = Array.from({ length: count }, (_, i) => ({
      agent: { id: String(i), name: names[i % names.length], createdAt: new Date(i * 1000).toISOString(), profile: null, featured: false, shared: i % 2 === 0, people: [] },
      threads: [],
    }))
    assert.deepEqual(replyOrder(sidebarOrder(contacts)), contacts)
  }
})
