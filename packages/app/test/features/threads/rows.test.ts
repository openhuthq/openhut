import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leadAsked, threadRows, type ThreadRow } from '../../../src/features/threads/rows.ts'

type Said = { id: string; role: string; metadata?: unknown }
const ask: Said = { id: 'm1', role: 'user', metadata: { to: ['chief', 'ops'] } }
const chief = (id: string): Said => ({ id, role: 'assistant', metadata: {} })
const ops = (id: string): Said => ({ id, role: 'assistant', metadata: { agentId: 'ops' } })
const show = (rows: ThreadRow<Said>[]) => rows.slice(1).map((row) => row.kind === 'pending' ? `${row.agentId}:${row.state}` : `${row.message.role === 'assistant' ? (row.message.metadata as { agentId?: string }).agentId ?? 'chief' : 'user'}:${row.live ? 'live' : row.message.id}`)

const CASES: { name: string; input: Parameters<typeof threadRows<Said>>[0]; rows: string[] }[] = [
  { name: 'both agents start: one starting row each, in the order the message tagged them', input: { stored: [ask], optimistic: [], lead: 'chief', turns: [{ agentId: 'ops', state: 'running' }, { agentId: 'chief', state: 'running' }], busy: true }, rows: ['chief:starting', 'ops:starting'] },
  { name: 'stop Ops while starting: Ops stopped row, Chief still starting, order kept', input: { stored: [ask, ops('m2')], optimistic: [], lead: 'chief', turns: [{ agentId: 'chief', state: 'running' }], busy: true }, rows: ['chief:starting', 'ops:m2'] },
  { name: 'retry Ops while Chief still starts: Ops shows queued at once in its own place, no duplicate', input: { stored: [ask], optimistic: [], lead: 'chief', turns: [{ agentId: 'chief', state: 'running' }, { agentId: 'ops', state: 'queued' }], busy: true }, rows: ['chief:starting', 'ops:queued'] },
  { name: 'stop all: one stopped row per agent, nothing pending', input: { stored: [ask, ops('m2'), chief('m3')], optimistic: [], lead: 'chief', turns: [], busy: false }, rows: ['chief:m3', 'ops:m2'] },
  { name: 'retry Ops with a stopped Chief: Chief once, Ops pending in its place', input: { stored: [ask, chief('m3')], optimistic: [], lead: 'chief', turns: [{ agentId: 'ops', state: 'running' }], busy: true }, rows: ['chief:m3', 'ops:starting'] },
  { name: 'a streamed reply takes its agent row; the other agent keeps its pending row', input: { stored: [ask], live: ops('t9'), optimistic: [], lead: 'chief', turns: [{ agentId: 'ops', state: 'running' }, { agentId: 'chief', state: 'queued' }], busy: true }, rows: ['chief:queued', 'ops:live'] },
  { name: 'a stream for an agent that already replied never adds a second row', input: { stored: [ask, ops('m2')], live: ops('m2b'), optimistic: [], lead: 'chief', turns: [], busy: true }, rows: ['chief:starting', 'ops:m2'] },
  { name: 'idle with nobody turning: no pending rows', input: { stored: [ask], optimistic: [], lead: 'chief', turns: [], busy: false }, rows: [] },
]

for (const each of CASES) test(each.name, () => assert.deepEqual(show(threadRows(each.input)), each.rows))

test('a message just sent shows at once with its agent starting', () => {
  const sent: Said = { id: 'local1', role: 'user' }
  assert.deepEqual(threadRows({ stored: [], optimistic: [sent], lead: 'chief', turns: [], busy: true }).map((row) => row.kind === 'pending' ? row.agentId : row.message.id), ['local1', 'chief'])
})

test('replies to an earlier message keep the order it addressed them in, even after a retry saved one later', () => {
  const ask = { id: 'm1', role: 'user', metadata: { to: ['ag_chief', 'ag_ops'] } }
  const ops = { id: 'm2', role: 'assistant', metadata: { agentId: 'ag_ops' } }
  const chief = { id: 'm3', role: 'assistant', metadata: {} }
  const next = { id: 'm4', role: 'user', metadata: { to: ['ag_chief'] } }
  const rows = threadRows({ stored: [ask, ops, chief, next], optimistic: [], lead: 'ag_chief', turns: [], busy: false })
  assert.deepEqual(rows.map((row) => row.kind === 'message' ? row.message.id : row.agentId), ['m1', 'm3', 'm2', 'm4'])
})

test('a thread says its lead leads only once the lead was asked or has answered', () => {
  const tagged: Said = { id: 'm1', role: 'user', metadata: { to: ['growth'] } }
  const growth: Said = { id: 'm2', role: 'assistant', metadata: { agentId: 'growth' } }
  assert.equal(leadAsked({ said: [tagged, growth], lead: 'ops' }), false)
  assert.equal(leadAsked({ said: [tagged, growth, { id: 'm3', role: 'user' }], lead: 'ops' }), true)
  assert.equal(leadAsked({ said: [tagged, { id: 'm4', role: 'assistant', metadata: { agentId: 'ops' } }], lead: 'ops' }), true)
})

test('messages sent while a reply streams show after it, saved ones first, then those still sending', () => {
  const first: Said = { id: 'm1', role: 'user' }
  const saved: Said = { id: 'm3', role: 'user' }
  const sending: Said = { id: 'qlocal', role: 'user' }
  const rows = threadRows({ stored: [first, saved], live: chief('m2'), optimistic: [], queued: [sending], lead: 'chief', turns: [{ agentId: 'chief', state: 'running' }], busy: true })
  assert.deepEqual(rows.map((row) => row.kind === 'message' ? `${row.message.id}${row.live ? ':live' : ''}${row.queued ? ':queued' : ''}` : row.agentId), ['m1', 'm2:live', 'm3:queued', 'qlocal:queued'])
})

test('an agent that already answered and is woken again (an approval, a routine) still shows its running turn', () => {
  const stored = [{ id: 'm1', role: 'user' }, { id: 'm2', role: 'assistant' }]
  const live = { id: 'm3', role: 'assistant' }
  assert.deepEqual(threadRows({ stored, live, optimistic: [], lead: 'ag_a', turns: [{ agentId: 'ag_a', state: 'running' }], busy: true }).map((row) => row.kind === 'message' ? [row.message.id, row.live] : [row.kind]), [['m1', false], ['m2', false], ['m3', true]])
  assert.deepEqual(threadRows({ stored, optimistic: [], lead: 'ag_a', turns: [{ agentId: 'ag_a', state: 'running' }], busy: true }).at(-1), { kind: 'pending', agentId: 'ag_a', state: 'starting' })
  assert.equal(threadRows({ stored, optimistic: [], lead: 'ag_a', turns: [], busy: false }).length, 2)
})
