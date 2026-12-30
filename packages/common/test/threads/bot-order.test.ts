import assert from 'node:assert/strict'
import { test } from 'node:test'
import { botOrder } from '../../src/threads/bot-order.ts'
import type { LiveBotBoard } from '../../src/live.ts'

const at = (n: number) => new Date(n * 1000).toISOString()
const bots = ['z', 'lead', 'helper', 'a'].map(id => ({ id, createdAt: at(1), featured: false }))
const thread = { id: 'job', agentId: 'lead', archived: false, createdAt: at(2), ends: [], status: null, turns: [] }
const board: LiveBotBoard = { id: 'lead', activity: 'idle', status: 'running', health: null, threads: [] }

test('a live board supersedes a stale summary, and only the running turn counts without a board', () => {
  const running = { agentId: 'helper', state: 'running' as const, startedAt: at(3) }
  const threads = [{ ...thread, activeWork: true, turns: [running] }, { ...thread, id: 'lead', activeWork: true }]
  const boards = new Map([[board.id, board]])
  const live = botOrder({ threads, boards })
  assert.deepEqual([...live.working], ['helper'])
  boards.clear()
  assert.deepEqual([...botOrder({ threads, boards }).working], ['helper', 'lead'])
})

test('the latest addressed event wins across chats, independent of input order and refresh fields', () => {
  const threads = [
    { ...thread, sends: [{ agentId: 'helper', at: at(5) }], updatedAt: at(100) },
    { ...thread, id: 'lead', sends: [{ agentId: 'lead', at: at(3) }] },
    { ...thread, id: 'other', ends: [{ agentId: 'lead', at: at(4), outcome: 'answered' as const, failedInARow: 0 }] },
    { ...thread, id: 'old', archived: true, sends: [{ agentId: 'z', at: at(8) }] },
    { ...thread, id: 'first', sends: [{ agentId: 'a', at: at(2) }] },
  ]
  for (const list of [threads, threads.toReversed()]) {
    const { compare } = botOrder({ threads: list, boards: new Map() })
    assert.deepEqual([...bots].sort(compare).map(bot => bot.id), ['helper', 'lead', 'a', 'z'])
  }
})

test('a bot you just made starts at the top, under the ones that are working', () => {
  const made = { id: 'made', createdAt: at(9), featured: false }
  const threads = [{ ...thread, id: 'lead', sends: [{ agentId: 'lead', at: at(5) }] }]
  const boards = new Map([['a', { ...board, id: 'a', activity: 'working' as const }]])
  assert.deepEqual([...bots, made].sort(botOrder({ threads, boards }).compare).map(bot => bot.id), ['a', 'made', 'lead', 'helper', 'z'])
})

test('the bot you are talking to keeps its place between replies, over one that has worked for longer', () => {
  const threads = [{ ...thread, id: 'lead', sends: [{ agentId: 'lead', at: at(1000) }] }]
  const boards = new Map([['a', { ...board, id: 'a', activity: 'working' as const }]])
  const first = (now: number) => [...bots].sort(botOrder({ threads, boards, now: now * 1000 }).compare)[0]!.id
  assert.equal(first(1100), 'lead')
  assert.equal(first(1400), 'a')
})
