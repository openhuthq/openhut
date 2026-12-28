import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accessOf, isPinned, activityOrder, sidebarOrder } from '../../../src/app/layout/sidebar-order.ts'

test('whole team access takes precedence over a saved list of people', () => {
  assert.equal(accessOf({ shared: false, people: [] }), 'Private')
  assert.equal(accessOf({ shared: false, people: ['sam@example.com'] }), 'Specific people')
  assert.equal(accessOf({ shared: true, people: ['sam@example.com'] }), 'Whole team')
})

test('the sidebar and shortcuts keep pins first, then preserve creation order within each access level', () => {
  const privateBot = { featured: false, shared: false, people: [] }
  const team = { ...privateBot, shared: true }
  const created = [
    { agent: { ...team, id: 'team' } },
    { agent: { ...privateBot, id: 'older' } },
    { agent: { ...team, featured: true, id: 'pin' } },
    { agent: { ...privateBot, people: ['sam@example.com'], id: 'picked' } },
    { agent: { ...privateBot, id: 'newer' } },
  ]
  const ordered = sidebarOrder(created)
  assert.deepEqual(ordered.map(({ agent: bot }) => bot.id), ['pin', 'older', 'newer', 'picked', 'team'])
  assert.deepEqual(ordered.filter(isPinned).map(({ agent: bot }) => bot.id), ['pin'])
})

test('the sidebar keeps pins in place and puts the bot that replied last first, then the newest of the rest', () => {
  const bot = { featured: false, shared: false, people: [], createdAt: '2026-12-01T10:00:00Z' }
  const reply = (botId: string, at: string) => ({ agentId: botId, at })
  const contacts = [
    { agent: { ...bot, featured: true, id: 'pin' }, threads: [{ ends: [reply('pin', '2026-12-18T12:00:00Z')] }] },
    { agent: { ...bot, id: 'quiet', createdAt: '2026-11-01T10:00:00Z' }, threads: [] },
    { agent: { ...bot, id: 'asked' }, main: { updatedAt: '2026-12-18T13:00:00Z', ends: [] }, threads: [{ ends: [reply('other', '2026-12-18T11:00:00Z')] }] },
    { agent: { ...bot, id: 'older' }, threads: [{ ends: [reply('older', '2026-12-18T09:00:00Z')] }] },
    { agent: { ...bot, id: 'newer' }, main: { ends: [reply('newer', '2026-12-18T10:00:00Z')] }, threads: [] },
  ]
  assert.deepEqual(activityOrder({ contacts, boards: new Map() }).map(({ agent: bot }) => bot.id), ['pin', 'newer', 'older', 'asked', 'quiet'])
})

test('bots with no messages yet start newest first across access groups and list sizes', () => {
  const names = ['J', 'Đặng Thị Ngọc Hân', '王秀英', 'نور الهدى', '👩🏽‍💻 Priya', 'Aleksandra Wiśniewska-Kowalczyk']
  for (const count of [0, 1, 1284]) {
    const contacts = Array.from({ length: count }, (_, i) => ({
      agent: { id: String(i), name: names[i % names.length], createdAt: new Date(i * 1000).toISOString(), featured: false, shared: i % 2 === 0, people: [] },
      threads: [],
    }))
    assert.deepEqual(activityOrder({ contacts: sidebarOrder(contacts), boards: new Map() }).map(row => row.agent), contacts.map(row => row.agent).reverse())
  }
})

test('live work leads, then sends, replies and new jobs count only for the bot involved', () => {
  const at = (n: number) => new Date(n * 1000).toISOString()
  const lead = { id: 'job', agentId: 'lead', createdAt: at(1), sends: [{ agentId: 'helper', at: at(8) }], ends: [{ agentId: 'writer', at: at(6) }] }
  const main = { id: 'dm', agentId: 'dm', sends: [{ agentId: 'dm', at: at(7) }], ends: [] }
  const contacts = ['pin2', 'lead', 'dm', 'writer', 'z', 'helper', 'pin1', 'busy', 'job', 'a'].map(id => ({
    agent: { id, createdAt: at(1), featured: id.startsWith('pin') },
    main: id === 'dm' ? main : undefined,
    threads: [lead, { id: 'new', agentId: 'job', createdAt: at(5), ends: [] }].filter(t => t.agentId === id),
  }))
  const boards = new Map([
    ['busy', { activity: 'working', threads: [] }],
    ['lead', { activity: 'waiting', threads: [{ agent: { state: 'idle' }, typing: [{}] }] }],
    ['pin1', { activity: 'working', threads: [] }],
  ])
  const order = () => activityOrder({ contacts, boards }).map(row => row.agent.id)
  assert.deepEqual(order(), ['pin2', 'pin1', 'busy', 'helper', 'dm', 'writer', 'job', 'a', 'lead', 'z'])
  boards.clear()
  main.sends[0].at = at(9)
  assert.deepEqual(order(), ['pin2', 'pin1', 'dm', 'helper', 'writer', 'job', 'a', 'busy', 'lead', 'z'])
})
