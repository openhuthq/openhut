import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answeredLater, asCoder, askerOf, coderOf, detailsBy, hasLine, messageRef, neverStarted, leadAsked, senderOf, threadRows, type ThreadRow } from '../../../src/features/threads/rows.ts'
import { lateTask } from '@openhut/common/threads/activity.ts'

type Said = { id: string; role: string; parts: { type: string }[]; metadata?: unknown }
const ask: Said = { id: 'm1', role: 'user', parts: [], metadata: { to: ['chief', 'ops'] } }
const chief = (id: string): Said => ({ id, role: 'assistant', parts: [], metadata: {} })
const ops = (id: string): Said => ({ id, role: 'assistant', parts: [], metadata: { agentId: 'ops' } })
const show = (rows: ThreadRow<Said>[]) => rows.slice(1).map((row) => row.kind === 'pending' ? `${row.agentId}:${row.state}` : `${row.message.role === 'assistant' ? (row.message.metadata as { agentId?: string }).agentId ?? 'chief' : 'user'}:${row.live ? 'live' : row.message.id}`)

const CASES: { name: string; input: Parameters<typeof threadRows<Said>>[0]; rows: string[] }[] = [
  { name: 'both bots start: one starting row each, in the order the message tagged them', input: { stored: [ask], optimistic: [], lead: 'chief', turns: [{ agentId: 'ops', state: 'running' }, { agentId: 'chief', state: 'running' }], busy: true }, rows: ['chief:starting', 'ops:starting'] },
  { name: 'stop Ops while starting: Ops stopped row, Chief still starting, order kept', input: { stored: [ask, ops('m2')], optimistic: [], lead: 'chief', turns: [{ agentId: 'chief', state: 'running' }], busy: true }, rows: ['ops:m2', 'chief:starting'] },
  { name: 'retry Ops while Chief still starts: Ops shows queued at once in its own place, no duplicate', input: { stored: [ask], optimistic: [], lead: 'chief', turns: [{ agentId: 'chief', state: 'running' }, { agentId: 'ops', state: 'queued' }], busy: true }, rows: ['chief:starting', 'ops:queued'] },
  { name: 'stop all: one stopped row per bot, nothing pending', input: { stored: [ask, ops('m2'), chief('m3')], optimistic: [], lead: 'chief', turns: [], busy: false }, rows: ['ops:m2', 'chief:m3'] },
  { name: 'retry Ops with a stopped Chief: Chief once, Ops pending in its place', input: { stored: [ask, chief('m3')], optimistic: [], lead: 'chief', turns: [{ agentId: 'ops', state: 'running' }], busy: true }, rows: ['chief:m3', 'ops:starting'] },
  { name: 'a streamed reply takes its bot row; the other bot keeps its pending row', input: { stored: [ask], live: ops('t9'), optimistic: [], lead: 'chief', turns: [{ agentId: 'ops', state: 'running' }, { agentId: 'chief', state: 'queued' }], busy: true }, rows: ['ops:live', 'chief:queued'] },
  { name: 'a stream for a bot that already replied never adds a second row', input: { stored: [ask, ops('m2')], live: ops('m2b'), optimistic: [], lead: 'chief', turns: [], busy: true }, rows: ['ops:m2', 'chief:starting'] },
  { name: 'idle with nobody turning: no pending rows', input: { stored: [ask], optimistic: [], lead: 'chief', turns: [], busy: false }, rows: [] },
]

for (const each of CASES) test(each.name, () => assert.deepEqual(show(threadRows(each.input)), each.rows))

test('a message just sent shows at once with its bot starting', () => {
  const sent: Said = { id: 'local1', role: 'user', parts: [] }
  assert.deepEqual(threadRows({ stored: [], optimistic: [sent], lead: 'chief', turns: [], busy: true }).map((row) => row.kind === 'pending' ? row.agentId : row.message.id), ['local1', 'chief'])
})

test('replies to an earlier message keep their sent order across later turns', () => {
  const ask = { id: 'm1', role: 'user', parts: [], metadata: { to: ['ag_chief', 'ag_ops'] } }
  const ops = { id: 'm2', role: 'assistant', parts: [], metadata: { agentId: 'ag_ops' } }
  const chief = { id: 'm3', role: 'assistant', parts: [], metadata: {} }
  const next = { id: 'm4', role: 'user', parts: [], metadata: { to: ['ag_chief'] } }
  const rows = threadRows({ stored: [ask, ops, chief, next], optimistic: [], lead: 'ag_chief', turns: [], busy: false })
  assert.deepEqual(rows.map((row) => row.kind === 'message' ? row.message.id : row.agentId), ['m1', 'm2', 'm3', 'm4'])
})

test('a thread says its lead leads only once the lead was asked or has answered', () => {
  const tagged: Said = { id: 'm1', role: 'user', parts: [], metadata: { to: ['growth'] } }
  const growth: Said = { id: 'm2', role: 'assistant', parts: [], metadata: { agentId: 'growth' } }
  assert.equal(leadAsked({ said: [tagged, growth], lead: 'ops' }), false)
  assert.equal(leadAsked({ said: [tagged, growth, { id: 'm3', role: 'user', parts: [] }], lead: 'ops' }), true)
  assert.equal(leadAsked({ said: [tagged, { id: 'm4', role: 'assistant', parts: [], metadata: { agentId: 'ops' } }], lead: 'ops' }), true)
})

test('messages sent while a reply streams show after it, saved ones first, then those still sending', () => {
  const first: Said = { id: 'm1', role: 'user', parts: [] }
  const saved: Said = { id: 'm3', role: 'user', parts: [] }
  const sending: Said = { id: 'qlocal', role: 'user', parts: [] }
  const rows = threadRows({ stored: [first, saved], live: chief('m2'), optimistic: [], queued: [sending], lead: 'chief', turns: [{ agentId: 'chief', state: 'running' }], busy: true })
  assert.deepEqual(rows.map((row) => row.kind === 'message' ? `${row.message.id}${row.live ? ':live' : ''}${row.queued ? ':queued' : ''}` : row.agentId), ['m1', 'm2:live', 'm3:queued', 'qlocal:queued'])
})

test('a message sent while background work is answered keeps its place, and its own answer under it', () => {
  const live = { ...chief('m2'), metadata: { mainWork: 'wrk_1' } }
  const rows = threadRows({ stored: [{ id: 'm1', role: 'user', parts: [] }, { id: 'm3', role: 'user', parts: [] }, chief('m4')], live, optimistic: [], lead: 'chief', turns: [{ agentId: 'chief', state: 'running' }], busy: true })
  assert.deepEqual(rows.map((row) => row.kind === 'message' ? `${row.message.id}${row.live ? ':live' : ''}${row.queued ? ':queued' : ''}` : row.agentId), ['m1', 'm2:live', 'm3', 'm4'])
})

test('a bot that already answered and is woken again (an approval, a routine) still shows its running turn', () => {
  const stored = [{ id: 'm1', role: 'user', parts: [] }, { id: 'm2', role: 'assistant', parts: [] }]
  const live = { id: 'm3', role: 'assistant', parts: [] }
  assert.deepEqual(threadRows({ stored, live, optimistic: [], lead: 'ag_a', turns: [{ agentId: 'ag_a', state: 'running' }], busy: true }).map((row) => row.kind === 'message' ? [row.message.id, row.live] : [row.kind]), [['m1', false], ['m2', false], ['m3', true]])
  assert.deepEqual(threadRows({ stored, optimistic: [], lead: 'ag_a', turns: [{ agentId: 'ag_a', state: 'running' }], busy: true }).at(-1), { kind: 'pending', agentId: 'ag_a', state: 'starting' })
  assert.equal(threadRows({ stored, optimistic: [], lead: 'ag_a', turns: [], busy: false }).length, 2)
})

test('a Claude Code, Codex or Gemini run is known by the coder on its replies', () => {
  assert.equal(coderOf([ask, chief('m2')]), undefined)
  assert.equal(coderOf([ask, { id: 'm2', role: 'assistant', parts: [], metadata: { coder: 'codex', working: true } }]), 'codex')
  assert.equal(coderOf([ask, { id: 'm2', role: 'assistant', parts: [], metadata: { coder: 'gemini' } }]), 'gemini')
  assert.equal(coderOf([ask, { id: 'm2', role: 'assistant', parts: [], metadata: { coder: 'aider' } }]), undefined)
})

test('a live row in a run wears the coder, other rows and plain threads stay as they are', () => {
  const pending = { id: 'pending-ag_a', role: 'assistant', parts: [], metadata: { agentId: 'ag_a' } }
  assert.deepEqual(asCoder(pending, 'codex').metadata, { agentId: 'ag_a', coder: 'codex' })
  assert.deepEqual(asCoder(pending, 'claude').metadata, { agentId: 'ag_a', coder: 'claude' })
  assert.equal(asCoder(pending, undefined), pending)
  assert.equal(asCoder(ask, 'codex'), ask)
})

test('a steer in a run is known by the bot that asked', () => {
  assert.equal(askerOf({ id: 'm1', role: 'user', parts: [], metadata: { author: 'Video Production', asked: { agentId: 'ag_video', threadId: 'ag_video' } } }), 'ag_video')
  assert.equal(askerOf({ id: 'm1', role: 'user', parts: [], metadata: { author: 'ann@acme.com' } }), undefined)
})

test('a persisted follow-up replaces its queued copy in the same row', () => {
  const local = { id: 'local', role: 'user', parts: [] }
  const stored = { id: 'm3', role: 'user', parts: [], metadata: { ref: local.id, followUp: true, read: false } }
  const rows = threadRows<Said>({ stored: [{ id: 'm1', role: 'user', parts: [] }, stored], live: chief('m2'), queued: [local], optimistic: [], lead: 'chief', turns: [], busy: true })
  assert.deepEqual(show(rows), ['chief:live', 'user:m3'])
  assert.deepEqual(show(threadRows<Said>({ stored: [{ id: 'm1', role: 'user', parts: [] }, { ...stored, metadata: { ref: local.id } }], optimistic: [local], lead: 'chief', turns: [], busy: true })), ['user:m3', 'chief:starting'])
  assert.equal(messageRef(stored), messageRef(local))
  assert.equal(answeredLater(stored), true)
  assert.equal(answeredLater(ask), false)
  const read = { ...stored, metadata: { ...stored.metadata, read: true } }
  const live = (...inputIds: string[]) => ({ ...chief('m2'), metadata: { inputIds } })
  const readRows = (reply: Said) => show(threadRows<Said>({ stored: [{ id: 'm1', role: 'user', parts: [] }, read], live: reply, optimistic: [], lead: 'chief', turns: [], busy: true }))
  assert.deepEqual(readRows(live('m1', 'm3')), ['user:m3', 'chief:live'], 'read before the reply began')
  assert.deepEqual(readRows(live('m1')), ['chief:live', 'user:m3'], 'it stays put until its place in the reply is known')
  assert.equal(answeredLater(read), false)
})

test('a chat app message belongs to the team member it matched, and keeps its own name when it matched nobody', () => {
  const people = [{ id: 'p1', email: 'sara@acme.test' }]
  const said = (metadata: unknown): Said => ({ id: 'm1', role: 'user', parts: [], metadata })
  assert.equal(senderOf({ message: said({ author: 'Sara in Slack', asker: 'p1' }), people }), 'sara@acme.test')
  assert.equal(senderOf({ message: said({ author: 'Guest', asker: 'gone' }), people }), 'Guest')
  assert.equal(senderOf({ message: said({ author: 'Guest' }), people }), 'Guest')
  assert.equal(senderOf({ message: said(undefined), people }), undefined)
})

test('two saved coder follow-ups stay queued, without a duplicate local echo or another pending bot', () => {
  const first = { id: 'm3', role: 'user', parts: [], metadata: { ref: 'local' } }
  const second = { id: 'm4', role: 'user', parts: [] }
  const rows = threadRows({ stored: [{ id: 'm1', role: 'user', parts: [] }, chief('m2'), first, second], runId: 'm2', optimistic: [], queued: [{ id: 'local', role: 'user', parts: [] }], lead: 'chief', turns: [], busy: true })
  assert.deepEqual(rows.map(row => row.kind === 'message' && [row.message.id, !!row.queued]), [['m1', false], ['m2', false], ['m3', true], ['m4', true]])
})

test('an answer names its job only when other messages came in between, or its question left the chat', () => {
  const tasks = [{ id: 'th_1', root: 'q1' }, { id: 'th_2', root: 'gone' }]
  const question: Said = { id: 'q1', role: 'user', parts: [] }
  const other: Said = { id: 'q2', role: 'user', parts: [] }
  const started: Said = { id: 'a1', role: 'assistant', parts: [], metadata: { answered: 'q1' } }
  const answer = (taskId: string): Said => ({ id: `${taskId}-main`, role: 'assistant', parts: [], metadata: { mainWork: taskId, taskId } })
  const late = (said: Said[]) => lateTask({ said, at: said.length - 1, tasks })?.id
  assert.equal(late([question, answer('th_1')]), undefined)
  assert.equal(late([question, started, answer('th_1')]), undefined)
  assert.equal(late([question, started, other, answer('th_1')]), 'th_1')
  assert.equal(late([question, answer('th_2'), answer('th_1')]), 'th_1')
  assert.equal(late([question, answer('th_2')]), 'th_2')
  assert.equal(late([question, other, started]), undefined)
  assert.equal(late([question, started, other, answer('th_1'), answer('th_1')]), undefined, 'the reply right above already names it')
})

test('Details sits under the question while the work runs, and under its answer once there is one', () => {
  const said: Said[] = [{ id: 'q1', role: 'user', parts: [] }, { id: 'q2', role: 'user', parts: [] }, { id: 'a1', role: 'assistant', parts: [], metadata: { taskId: 'th_1' } }, { id: 'a2', role: 'assistant', parts: [], metadata: { answers: ['q2', 'q3'] } }]
  const task = (id: string, root: string | null) => ({ id, root })
  const at = (open: string[], tasks = [task('th_1', 'q1'), task('th_2', 'q2'), task('th_3', null)]) => [...detailsBy({ said, tasks, open: ({ id }) => open.includes(id) })].map(([id, each]) => [id, each.map((one) => one.id)])
  assert.deepEqual(at([]), [['a1', ['th_1']], ['a2', ['th_2']]])
  assert.deepEqual(at(['th_1']), [['q1', ['th_1']], ['a2', ['th_2']]])
  assert.deepEqual(at([], [task('th_9', 'q9')]), [['q9', ['th_9']]])
  assert.deepEqual(at([], [{ ...task('th_9', 'q9'), activeWork: true }]), [], 'Working on opens it')
  assert.equal(detailsBy({ said, tasks: [task('th_1', 'q1')], current: 'th_1', open: () => false }).size, 0)
})

test('a stopped reply to messages that only waited was never started', () => {
  const said: Said[] = [{ id: 'q1', role: 'user', parts: [] }, { id: 'q2', role: 'user', parts: [], metadata: { followUp: true } }, { id: 'q3', role: 'user', parts: [], metadata: { followUp: true } }]
  const never = (metadata: object) => neverStarted({ said, message: { id: 'a1', role: 'assistant', parts: [], metadata } })
  assert.equal(never({ stopped: true, answered: 'q2' }), true)
  assert.equal(never({ stopped: true, answered: 'q3', answers: ['q2', 'q3'] }), true)
  assert.equal(never({ stopped: true, answered: 'q2', answers: ['q1', 'q2'] }), false)
  assert.equal(never({ stopped: true, answered: 'q1' }), false)
  assert.equal(never({ stopped: true }), false)
  assert.equal(never({ answered: 'q2' }), false)
})

test('a message has a line only when its job waits or went wrong, never while it runs', () => {
  const task = { id: 'th_1', activeWork: false, waiting: false, waitingFor: null, status: null, progress: null }
  const has = (more: object, asking = false) => hasLine({ task: { ...task, ...more } as Parameters<typeof hasLine>[0]['task'], ended: new Set(['th_1']), asking })
  assert.deepEqual([has({}), has({ activeWork: true }), has({ waiting: true }), has({ waiting: true }, true), has({ status: 'stopped' }), has({ status: 'failed' })], [false, false, true, false, false, false])
})
