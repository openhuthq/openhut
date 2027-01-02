import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endedStopped, liveBelow, opensTo, runLine, stillReads, workedOn } from '../../src/threads/activity.ts'

const MIN = 60_000
const NOW = Date.now()
const at = (minutes: number) => `msg_${Math.round(NOW + minutes * MIN).toString(36).padStart(9, '0')}abc`
const reply = (minutes: number, { ms = 0, working, calls = [], said }: { ms?: number; working?: boolean; calls?: object[]; said?: string } = {}) => ({
  id: at(minutes), role: 'assistant', metadata: { coder: 'codex', ...working && { working } }, parts: [...said ? [{ type: 'text', text: said }] : [], { type: 'data-work', data: { ms, calls } }],
})
const asked = (minutes: number) => ({ id: at(minutes), role: 'user', parts: [{ type: 'text', text: 'Fix it' }] })
const step = (status: string) => ({ id: 'a', tool: 'terminal', label: 'Run tests', past: 'Ran tests', status })
const thread = (messages: object[], more: object = {}) => ({ messages, activeWork: false, waiting: false, waitingFor: null, status: null, progress: null, ...more }) as never
const nameOf = (email: string) => email === 'sam@example.org' ? 'Sam' : undefined
const ago = (since = 0) => Math.round((NOW - since) / 1000)

test('a clock leaves out the wait for an approval, and stops on the number it showed', () => {
  const work = [reply(-250, { ms: 2 * MIN }), reply(-1, { working: true })]
  const going = runLine({ nameOf, thread: thread([asked(-251), ...work], { activeWork: true }) })
  assert.deepEqual([going.word, ago(going.startedAt)], ['Running', 180])
  const done = runLine({ nameOf, thread: thread([asked(-251), work[0]!, reply(-1, { ms: MIN })]) })
  assert.deepEqual([done.word, done.ms], ['Done', 3 * MIN])
  assert.deepEqual(workedOn([{ startedAt: 1000, ms: MIN }, { startedAt: 1000 + MIN + 5000, ms: MIN }, { startedAt: 2000, ms: 10 }]), { ms: 2 * MIN + 5000, startedAt: 1000 }, 'a short gap, like a computer that starts, is part of it')
  assert.equal(workedOn([{ startedAt: Infinity, ms: 30 }]).ms, 30, 'a reply not saved yet has only its own time')
})

test('work sent to a run that still works waits its turn: the head keeps its clock and the new row says Queued', () => {
  const busy = thread([asked(-13), reply(-12, { working: true, calls: [step('running')] }), asked(-2)], { activeWork: true })
  const head = runLine({ nameOf, thread: busy })
  assert.deepEqual([head.word, head.detail, ago(head.startedAt)], ['Running', 'Running a command', 720])
  assert.equal(runLine({ nameOf, thread: busy, span: { from: at(-2) } }).word, 'Queued')
  assert.equal(runLine({ nameOf, thread: thread([asked(-2)], { activeWork: true }) }).word, 'Starting')
  assert.equal(runLine({ nameOf, thread: undefined, fresh: true }).word, 'Starting')
})

test('a row says once who it waits for, and what about', () => {
  const held = (more: object) => { const { state, word, detail } = runLine({ nameOf, thread: thread([asked(-5), reply(-4, { ms: MIN, said: 'I need the key.' })], more) }); return [state, word, detail] }
  assert.deepEqual(held({ waiting: true }), ['needs', 'Waiting for you', 'I need the key.'])
  assert.deepEqual(held({ waiting: true, progress: { waitingOn: 'an approval: Merge PR #12', steps: [] } }), ['needs', 'Waiting for you', 'An approval: Merge PR #12'])
  assert.deepEqual(held({ waitingFor: 'sam@example.org' }), ['needs', 'Waiting for Sam', 'I need the key.'])
})

test('after a step that failed a working run thinks, and doesn’t go back to old words', () => {
  const now = (status: string) => runLine({ nameOf, thread: thread([asked(-5), reply(-4, { working: true, said: 'I look first.', calls: [step(status)] })], { activeWork: true }) }).detail
  assert.deepEqual(['running', 'done', 'failed'].map(now), ['Running a command', 'Running a command', 'Thinking'])
})

test('a reply counts as stopped only when what ended last was', () => {
  const [long, short] = [{ state: 'done' as const, startedAt: 1, ms: 300 }, { state: 'stopped' as const, startedAt: 1, ms: 20 }]
  const ended = (runs: Parameters<typeof endedStopped>[0]['runs'], turns: { startedAt: number; ms: number }[] = []) => endedStopped({ runs, turns })
  assert.deepEqual([ended([long, short]), ended([short, long]), ended([{ ...long, ms: 10 }, short]), ended([])], [false, false, true, false])
  assert.equal(ended([short], [{ startedAt: 100, ms: 5 }]), false, 'the bot answered after it')
})

test('each message sent to a busy run has its own row: the one it works on runs, and those after it wait', () => {
  const messages = [asked(-20), reply(-19, { ms: MIN }), asked(-10), asked(-8), reply(-7, { working: true, calls: [step('running')] }), asked(-3)]
  const row = (from?: number, until?: number) => runLine({ nameOf, thread: thread(messages, { activeWork: true }), span: { ...from && { from: at(from) }, ...until && { until: at(until) } } }).word
  assert.deepEqual([row(undefined, -10), row(-8, -3), row(-3)], ['Done', 'Running', 'Queued'])
})

test('a row and the head of its chat count from the last message, and the reply counts all of it', () => {
  const both = thread([asked(-20), reply(-19, { ms: 5 * MIN }), asked(-4), reply(-3, { ms: 2 * MIN })])
  const { ms, stretches } = runLine({ nameOf, thread: both })
  assert.deepEqual([ms, stretches.map((each) => each.ms)], [2 * MIN, [5 * MIN, 2 * MIN]])
})

test('the chat has one live line: a run in the last reply is it, unless the bot itself works on a job', () => {
  const said = [{ id: at(-1), role: 'assistant', parts: [{ type: 'data-runs', data: [{ id: 'th_run' }] }] }]
  const job = (id: string, more: object = {}) => ({ id, title: id, root: null, waiting: false, workers: [], ...more })
  const below = (...jobs: ReturnType<typeof job>[]) => liveBelow({ bot: 'ag_1', jobs, said, commands: [] })
  const run = job('new', { workers: ['th_run'] })
  assert.deepEqual(below(job('old'), run), { title: 'Thinking', job: 'new' })
  assert.equal(below(job('old'), run, job('read', { doing: 'Reading the change' }))?.title, 'Reading the change')
  assert.equal(below(job('old'))?.title, 'old')
})

test('a job with one worker opens that run', () => {
  assert.deepEqual([opensTo({ id: 'job', workers: ['run.turn'] }), opensTo({ id: 'job', workers: ['one.1', 'two.1'] }), opensTo({ id: 'job', workers: [] })], ['run', 'job', 'job'])
})

test('a bot reads on after its runs, unless a person stopped them all', () => {
  const reads = (...states: ('done' | 'stopped')[]) => stillReads({ doing: 'Thinking', runs: states.map((state) => ({ state })) })
  assert.deepEqual([reads(), reads('done'), reads('stopped', 'done'), reads('stopped'), stillReads({ runs: [] })], [true, true, true, false, false])
})
