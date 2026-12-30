import { addressedText } from '../../src/threads/reply.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { answerTo, askersOf, mainTask, taskDetail, executionError, executionSteps, activityRuns, botActivity, liveBelow, historyPath, tasksByRoot } from '../../src/threads/activity.ts'
import type { LiveBotBoard, LiveThreadBoard } from '../../src/live.ts'

const live = (id: string, taskId?: string): LiveThreadBoard => ({ id, taskId, agent: { state: 'working' }, typing: [] })
const board = (...threads: LiveThreadBoard[]) => ({ id: 'ops', threads, activity: 'working' } as LiveBotBoard)
const task = { id: 'order', agentId: 'ops', title: 'Order', turns: [], waiting: false, activeWork: true, progress: null }
test('one visible task across the owner turn, handoff, and worker, even with an unrelated approval', () => {
  const items = [task, { ...task, id: 'refund', waiting: true, activeWork: false }]
  const worker = live('codex', 'order')
  worker.startedAt = '2026-12-26T09:01:00.000Z'
  const routine = live('daily')
  assert.equal(botActivity('ops', board(worker, routine), items).startedAt, worker.startedAt)
  assert.equal(botActivity('ops', board(live('ops', 'order'), worker, routine), [task]).label, 'Working on 2')
  assert.equal(botActivity('ops', board(worker, routine), [task]).count, 2)
  assert.equal(botActivity('ops', board(live('ops', 'order'), worker, routine), [task]).items.length, 2, 'the owner turn is the same job')
  assert.equal(botActivity('ops', board(worker, routine), items).label, 'Waiting for you', 'what waits for you comes before what runs')
  assert.deepEqual(botActivity('ops', board(worker, routine), items).items.map((item) => item.id), ['refund', 'order', 'daily'])
  assert.equal(botActivity('ops', board(), items).label, 'Waiting for you')
  assert.equal(botActivity('ops', board(), [task]).label, undefined)
  assert.deepEqual(['mate', 'ops'].map((agentId) => botActivity('ops', board(), [{ ...task, turns: [{ agentId, state: 'running' as const, startedAt: 'now' }] }]).count), [1, 0], 'a teammate on its job')
})
test('the list says who asked, the step and where the job is in the chat, and names a waiting job once', () => {
  const progress = { state: 'working' as const, waitingOn: null, links: [], steps: [{ text: 'Read it', done: true }, { text: 'Fix it', done: false }] }
  const job = { ...task, root: 'msg_1', startedBy: 'ana@example.com', progress }
  const refund = { ...task, id: 'refund', title: 'Refund', root: 'msg_2', startedBy: 'bo@example.com', waiting: true, activeWork: false }
  const chat = { ...task, id: 'ops', title: 'Ops', waiting: true, activeWork: false }
  const earlier = { ...job, id: 'earlier', root: 'msg_0' }
  assert.deepEqual(botActivity('ops', board(live('ops', 'order'), live('codex', 'earlier')), [job, earlier, refund]).items.map((item) => item.id), ['refund', 'earlier', 'order'], 'what waits for you first, then the order you asked')
  assert.deepEqual(botActivity('ops', board(live('codex', 'order')), [job, refund, chat]).items, [
    { id: 'refund', waiting: true, title: 'Refund', detail: 'Waiting for you', root: 'msg_2', askedBy: 'bo@example.com' },
    { id: 'order', waiting: false, title: 'Order', detail: 'Fix it', root: 'msg_1', askedBy: 'ana@example.com' },
  ])
  const routine = live('daily')
  routine.agent.answering = ['cy@example.com']
  assert.deepEqual(botActivity('ops', board(routine), []).items, [{ id: 'daily', waiting: false, title: 'Background work', detail: 'Working', root: null, askedBy: 'cy@example.com' }])
})
test('the chat’s own reply is not on the list, but its open question is', () => {
  const chat = { ...task, id: 'ops', title: 'Ops' }
  assert.equal(botActivity('ops', board(live('ops')), [chat]).label, undefined)
  assert.equal(botActivity('ops', undefined, [chat]).label, undefined)
  assert.deepEqual(botActivity('ops', board(live('ops')), [{ ...chat, waiting: true }]).items, [{ id: 'ops', waiting: true, title: 'This chat', detail: 'Waiting for you', root: null, askedBy: null }])
})

test('a review in the background is never a row of its own, and counts for the job it is about', () => {
  assert.deepEqual(botActivity('ops', board(live('ops.background')), []).items, [])
  assert.deepEqual(botActivity('ops', board(live('ops.background', 'order')), [task]).items.map((item) => item.id), ['order'])
})

test('a chat has one live line for all that runs in the background, and it stays under the card of a job', () => {
  const said = [{ id: 'msg_1', role: 'user', parts: [] }, { id: 'msg_2', role: 'assistant', parts: [{ type: 'data-runs', data: [{ id: 'run' }] }], metadata: { taskId: 'Order' } }]
  const job = (id: string, root: string | null, waiting = false) => ({ id, title: id, root, waiting, startedAt: 'then' })
  const order = job('Order', 'msg_1')
  const below = (more: object) => liveBelow({ jobs: [order, job('Refund', 'msg_0', true), job('ops', null)], bot: 'ops', said, ...more })
  assert.deepEqual(below({}), { title: 'Working', startedAt: 'then' })
  assert.deepEqual(below({ said: [said[0]] }), { title: 'Order', startedAt: 'then' })
  assert.deepEqual(below({ said: [...said, { id: 'msg_3', role: 'user', parts: [] }] }), { title: 'Order', startedAt: 'then' })
  assert.deepEqual(below({ jobs: [order, job('Daily', null), job('Weekly', null)], said: [said[0]], commands: [{ title: 'Deploy', startedAt: 'now' }] }), { title: 'Working on 4 jobs', startedAt: 'now' })
})

test('the live line says what the bot does once it checks a finished job itself', () => {
  const line = (agent: LiveThreadBoard['agent']) => liveBelow({ jobs: botActivity('ops', board({ ...live('ops.background', 'order'), agent }), [task]).items, bot: 'ops', said: [] })?.title
  assert.equal(line({ state: 'working', step: 'Run the tests' }), 'Run the tests')
  assert.deepEqual([line({ state: 'thinking' }), line({ state: 'replying' })], ['Thinking', 'Writing'])
  assert.equal(liveBelow({ jobs: botActivity('ops', board(live('codex', 'order')), [task]).items, bot: 'ops', said: [] })?.title, 'Order')
  const { items, checking } = botActivity('ops', board({ ...live('ops.background'), agent: { state: 'working', step: 'Read the log' } }), [])
  assert.equal(liveBelow({ jobs: items, checking, bot: 'ops', said: [] })?.title, 'Read the log', 'a job of the chat itself has no row')
})

test('the live line wears the teammate who works on the job', () => {
  const turns = [{ agentId: 'scout', state: 'running' as const, startedAt: 'now' }]
  const { items } = botActivity('ops', board(), [{ ...task, turns }])
  assert.equal(liveBelow({ jobs: items, bot: 'ops', said: [] })?.teammate, 'scout')
})

test('typing, other bots and idle tasks never keep Working on', () => {
  const idle = live('typing')
  idle.agent.state = 'idle'
  assert.equal(botActivity('ops', board(idle), []).count, 0)
  assert.equal(botActivity('ops', undefined, [task, { ...task, id: 'another', agentId: 'other' }]).count, 1)
  assert.equal(historyPath('th_a', 'msg_1+2'), '/api/threads/th_a/history?before=msg_1%2B2')
})

test('activity expands each execution once, including saved runs missing from messages', () => {
  const run = { id: 'one', coder: 'codex' as const, title: 'Restore icon' }
  const older = { ...run, id: 'two' }
  const parts = [{ type: 'data-runs', data: [run, run, null] }]
  assert.deepEqual(activityRuns([{ id: 'a', role: 'assistant', parts }, { id: 'b', role: 'user', parts: [{ type: 'data-runs', data: [{ ...run, id: 'fake' }] }] }], [run, older]), [run, older])
})

test('only hide the explicit address of the current bot at the start of the message', () => {
  const metadata = { mentions: [{ kind: 'agent', id: 'g', name: 'Growth' }] }
  assert.equal(addressedText('@Growth try it', 'g', metadata), 'try it')
  assert.equal(addressedText('@Growth try it', 's', metadata), '@Growth try it')
  assert.equal(addressedText('Ask @Growth', 'g', metadata), 'Ask @Growth')
  assert.equal(addressedText('@Growth', 'g', metadata), '@Growth')
})

test('failed startup has a readable reason and no synthetic completed task', () => {
  assert.equal(executionError("Didn't start: OpenHut couldn't wake the bot: Sandbox bx_123"), 'Its computer didn’t start.')
  assert.equal(executionError('Build failed'), 'Build failed')
  assert.deepEqual(executionSteps({ title: 'Clear chat', progress: { state: 'blocked', waitingOn: null, steps: [{ text: 'Clear chat', done: true }], links: [] } }), [])
})

test('the first chat response groups messages before live task lists arrive', () => {
  const one = { root: 'price', replies: 0 }
  const two = { root: 'timer', replies: 0 }
  assert.deepEqual([...tasksByRoot([one, two]).values()], [one, two])
  const answered = { ...one, replies: 1 }
  const groups = tasksByRoot([one, two], [answered])
  assert.equal(groups.get('price'), answered)
  assert.equal(groups.get('timer'), two, 'an old task that left the open list keeps its Details')
})

test('a Main task has a plan before any reply, then its answer or delegated activity', () => {
  const progress = { state: 'working' as const, steps: [{ text: 'Check redirects', done: false }], links: [], waitingOn: null }
  const thread = { replies: 0, progress, messages: [{ id: 'root', role: 'user' as const, parts: [{ type: 'text', text: 'Fix SEO' }] }] }
  assert.deepEqual(taskDetail(thread).progress?.steps, progress.steps)
  assert.equal(mainTask(board(live('ops', 'seo'))), 'seo')
  assert.equal(mainTask(board(live('other', 'seo'))), undefined)
  assert.equal(taskDetail(thread, { answer: 'Fixed' }).answer, 'Fixed')
  const delegated = taskDetail(thread, { answer: 'Checking', runs: [{ id: 'worker', coder: 'codex', title: 'Check' }] })
  assert.equal(delegated.runs.length, 1)
  assert.equal(delegated.answer, undefined)
})

type Said = { id: string; role: string; metadata?: { author?: string } }
const from = (id: string, author: string): Said => ({ id, role: 'user', metadata: { author } })
const reply = (id: string, metadata: object): Said => ({ id, role: 'assistant', metadata })

test('an answer names who asked only when it is not already clear', () => {
  const asked = (said: Said[], metadata: object, after: Said[] = []) => askersOf({ message: reply('a1', metadata), said: [...said, reply('a1', metadata), ...after], senderOf: (each) => each.metadata?.author })
  const [maya, sam] = [from('q1', 'maya'), from('q2', 'sam')]
  assert.deepEqual(asked([maya], { answered: 'q1' }), [])
  assert.deepEqual(asked([maya, sam], { answered: 'q1' }), ['maya'])
  assert.deepEqual(asked([maya, sam], { answered: 'q2', inputIds: ['q1', 'q2'] }), ['maya', 'sam'])
  assert.deepEqual(asked([maya, from('q2', 'maya')], { answered: 'q2', answers: ['q1', 'q2'] }), [])
  assert.deepEqual(asked([from('a0', 'maya'), sam], { answered: 'q2' }), [], 'sam wrote after the reply started, so its id is later, and still stands right above it')
  assert.deepEqual(asked([maya], { answered: 'q1' }, [sam]), [], 'a later question changes nothing')
  assert.deepEqual(asked([maya, sam, reply('a0', { answered: 'q1' })], { answered: 'q2' }), ['sam'], 'the answer right above is for somebody else')
  assert.deepEqual(asked([maya, from('q2', 'maya'), reply('a0', { answered: 'q1' })], { answered: 'q2' }), [])
})

test('a job is answered by the last reply that names it, else by the last one to its question', () => {
  const said = [from('q1', 'maya'), reply('a1', { answered: 'q1' }), reply('a2', { taskId: 't1' }), reply('a3', { answered: 'q3', answers: ['q1', 'q3'] })]
  assert.equal(answerTo({ said, task: { id: 't1', root: 'q1' } })?.id, 'a2')
  assert.equal(answerTo({ said, task: { id: 't2', root: 'q1' } })?.id, 'a3')
  assert.equal(answerTo({ said, task: { id: 't3', root: null } }), undefined)
})
