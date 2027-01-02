import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { replyText } from '@openhut/common/threads/reply.ts'
import { briefing } from '../../../src/plugins/inbox/briefing.ts'
import { db, migrate, store } from '../../../src/server/platform/db.ts'
import { config } from '../../../src/server/platform/config.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { startDurable, stopDurable } from '../../../src/core/durable.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { backgroundOf, turns } from '../../../src/server/threads/turns.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { inboxService } from '../../../src/plugins/inbox/inbox-service.ts'
import { routineService } from '../../../src/plugins/inbox/routines.ts'
import { activity } from '../../../src/plugins/chat/activity.ts'
import { main } from '../../../src/plugins/inbox/main.ts'
import { jobs } from '../../../src/plugins/computer/jobs.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import { runs } from '../../../src/plugins/coders/run.ts'
import { chatIn, done, fakeLoop, gate, say, tool } from '../../helpers/fake-loop.ts'
import { addPeople } from '../../server/people.ts'

config.durableInline = false
const botId = 'ag_auditbot'
const actor = { id: 'usr_qaownerr', email: 'qa@example.com', role: 'owner' as const }
const replies = async () => (await threadService.get({ id: botId })).messages.filter((m) => m.role === 'assistant')
const origin = { platform: 'api_server', chat_id: botId }
let worker = ''
fakeLoop(async ({ session, text }) => {
  if (chatIn(session) !== botId) return 'QA'
  const here = { ...origin, chat_id: session }
  if (text.includes('Webhook ') && text.includes('alert-payload')) {
    await briefing.tool.run({ title: 'Database recovered' }, { bot: { id: botId, owner_id: actor.id, net: 150 }, origin: here })
    return 'Database recovered.'
  }
  if (text.includes('video retry')) return 'Video ready'
  if (text.includes('no device')) return '[SILENT]'
  if (text.includes('check mobile')) {
    const title = 'Fix navigation'
    const parentId = await threadService.threadFor({ botId, origin: here, title })
    worker = await runs.start({ botId, parentId, coder: 'codex', title, cwd: '~', flags: [] })
    return 'Checking.'
  }
  return 'Other request.'
})

async function expectReplies(count: number) {
  for (let n = 0; n < 100; n++) {
    if ((await replies()).length >= count && ![botId, backgroundOf(botId)].some((lane) => threadService.currentTurn(lane))) break
    await pause(80)
  }
  const found = await replies()
  assert.equal(found.length, count)
  return found
}

async function missWake(event: Parameters<typeof main.receive>[0]) {
  const flush = mock.method(chat, 'flush', async () => {
    throw Error('queue unavailable')
  })
  try {
    await assert.rejects(main.receive(event), /queue unavailable/)
  } finally {
    flush.mock.restore()
  }
}

async function crash(id: string, inputIds: string[]) {
  const chunks = [
    { type: 'start', messageId: id, messageMetadata: { agentId: botId, inputIds } },
    {
      type: 'data-work',
      id: 'work',
      data: {
        ms: 4,
        calls: [
          { id: 'tool', tool: 'terminal', app: null, kind: 'change', label: 'Run', past: 'Ran', ms: 4, status: 'done' },
        ],
      },
    },
  ]
  await db.insertInto('turn').values({ id, thread_id: botId, agent_id: botId }).execute()
  await db
    .insertInto('turn_chunk')
    .values(chunks.map((chunk, seq) => ({ turn_id: id, seq, chunk: JSON.stringify(chunk) })))
    .execute()
  await threadService.recover()
}

test('Main processes persisted inputs on ' + store.kind, { timeout: 40000 }, async (t) => {
  await migrate()
  await addPeople({ ...actor, removed_at: null })
  await db
    .insertInto('agent')
    .values({
      id: botId,
      name: 'QA',
      owner_id: actor.id,
      instructions: '# QA',
      model: 'sonnet',
      net: 25,
      channel_key: seal('k'.repeat(48)),
      awake: true,
    })
    .execute()
  await startDurable()
  t.after(() => stopDurable())
  const scheduledAt = new Date(Date.now() - 60_000)
  const id = 'rt_mobcheck'
  await db.insertInto('routine').values({ id, agent_id: botId, name: 'Mobile QA', plan: 'check mobile',
    origin: JSON.stringify(origin), cron: '0 * * * *', next_run_at: scheduledAt }).execute()
  const last = async () => (await routineService.list({ actor, botId })).find(row => row.id === id)?.last
  const offline = mock.method(chat, 'flush', async () => { throw Error('queue unavailable') })
  await routineService.tick(new Date())
  offline.mock.restore()
  assert.equal((await last())?.status, 'open')
  await routineService.tick(new Date())
  await chat.sweep()
  const [initial] = await expectReplies(1)
  assert.ok(worker)
  const attempt = threadService.newMessageId()
  await db.updateTable('delegation').set({ status: 'working', reply_id: attempt }).where('thread_id', '=', worker).execute()
  assert.equal((await last())?.status, 'open', 'a progress reply is not a final outcome')
  await assert.rejects(routineService.runNow({ botId, id }), { status: 409 })
  const result = { kind: 'worker', botId, worker, attempt, status: 'paused', summary: 'no device' } as const
  const outside = await runs.start({
    botId,
    parentId: 'th_missing1',
    coder: 'codex',
    title: 'Unrelated',
    cwd: '~',
    flags: [],
  })
  const outsideId = threadService.newMessageId()
  await db
    .updateTable('delegation')
    .set({ status: 'working', reply_id: outsideId })
    .where('thread_id', '=', outside)
    .execute()
  await assert.rejects(main.receive({ ...result, worker: outside, attempt: outsideId }), /isn't in the bot's chat/)
  const other = await db.selectFrom('delegation').select('status').where('thread_id', '=', outside).executeTakeFirstOrThrow()
  assert.equal(other.status, 'working')
  await db.deleteFrom('delegation').where('thread_id', '=', outside).execute()

  await missWake(result)
  assert.equal((await last())?.status, 'open', 'the bot has not reviewed the result yet')
  await assert.rejects(threadService.delete({ actor, id: botId, uploads: [] }), { status: 409 })
  await assert.rejects(threadService.settleMain({ actor, id: botId, lastMessageId: initial.id }), { status: 409 })
  await main.receive(result)
  await threadService.add({
    threadId: botId,
    messages: [{ id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: 'What about CI?' }] }],
  })
  await chat.sweep()
  const work = (message: typeof initial) => (message.metadata as { mainWork?: string }).mainWork
  const [, ...both] = await expectReplies(3)
  const [question, report] = both.sort((a, b) => Number(!!work(a)) - Number(!!work(b)))
  assert.equal(question.parts[0].text, 'Other request.')
  assert.match(String(report.parts[0].text), /background work paused/)
  assert.ok(work(initial))
  assert.equal(work(report), work(initial))
  assert.equal(work(question), undefined)

  const retry = threadService.newMessageId()
  await db.updateTable('delegation').set({ status: 'working', reply_id: retry }).where('thread_id', '=', worker).execute()
  await main.receive(result)
  await main.receive({ ...result, attempt: retry, status: 'done', summary: 'video retry' })
  const video = (await expectReplies(4))[3]
  assert.equal(video.parts[0].text, 'Video ready')
  assert.equal(work(video), work(initial))
  const task = (initial.metadata as { taskId: string }).taskId
  assert.equal((await threadService.history(task)).answer, 'Video ready')
  assert.equal((await last())?.text, 'Video ready')
  assert.equal((await last())?.at, scheduledAt.toISOString())
  const summary = await activity({ botId })
  assert.match(summary, /ran routine "Mobile QA": Video ready/)
  assert.doesNotMatch(summary, /Checking\./)
  await crash(video.id, (video.metadata as { mainAnswers: string[] }).mainAnswers)
  assert.equal((await replies())[3].parts[0].text, 'Video ready')

  await missWake({ kind: 'job', botId, jobId: 'job_backup', at: new Date(), legacyThread: botId, summary: 'Backup complete' })
  const pending = () => threadService.unanswered({ threadId: botId, botId })
  const ids = (await pending()).map((each) => each.id)
  assert.equal(ids.length, 1)
  const interrupted = threadService.newMessageId()
  const newer = threadService.newMessageId()
  await threadService.add({
    threadId: botId,
    messages: [{ id: newer, role: 'user', parts: [{ type: 'text', text: 'Another request' }] }],
  })
  await crash(interrupted, ids)
  assert.deepEqual(
    (await pending()).map((each) => each.id),
    [newer],
  )
  await chat.sweep()
  await expectReplies(6)
  assert.deepEqual(await pending(), [])
  await threadService.delete({ actor, id: botId, uploads: [] })
  await chat.sweep()
  assert.deepEqual(await pending(), [])
  assert.deepEqual(await replies(), [])
  assert.deepEqual((await threadService.get({ id: botId, actor, includeTasks: true })).tasks, [])

  const hook = await inboxService.createSource({ actor, agentId: botId, name: 'Database alerts' })
  const source = await db.selectFrom('webhook').selectAll().where('id', '=', hook.id).executeTakeFirstOrThrow()
  await inboxService.deliver({ source, body: 'alert-payload' })
  await inboxService.deliver({ source, body: 'alert-payload' })
  const [review] = await expectReplies(1)
  assert.equal(review.parts[0].text, 'Database recovered.')
  assert.deepEqual(await briefing.findings(actor), [{ id: review.id, threadId: botId, agentId: botId, title: 'Database recovered' }])
  const log = (review.metadata as { taskId: string }).taskId
  assert.deepEqual(await threadService.unanswered({ threadId: log, botId }), [])
  assert.doesNotMatch(JSON.stringify((await threadService.get({ id: botId })).messages), /alert-payload/)
  assert.match(await activity({ botId }), /answered webhook "Database alerts": Database recovered/)
  await db.deleteFrom('delivery').where('webhook_id', '=', hook.id).execute()
  await threadService.settleMain({ actor, id: botId, lastMessageId: review.id })
  const [saved] = await briefing.findings(actor)
  assert.equal(saved.id, review.id)
  assert.notEqual(saved.threadId, botId)
  assert.match(await activity({ botId }), /answered webhook "Database alerts": Database recovered/)
})

test('a turn that only starts a command is not a failed one', { timeout: 20000 }, async (t) => {
  const id = 'ag_quietcmd'
  await db.insertInto('agent').values({ id, name: 'Builder', owner_id: actor.id, instructions: '# Builder', model: 'sonnet', net: 41, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  await startDurable()
  t.after(() => stopDurable())
  const exec = mock.method(agentd, 'exec', async () => ({ output: '', code: 0, timedOut: false }))
  t.after(() => exec.mock.restore())
  const loop = fakeLoop(async function* ({ session }) {
    yield tool({ tool: 'terminal', toolCallId: 'build', status: 'running', label: 'Build' })
    await jobs.start({ botId: id, origin: { ...origin, chat_id: session }, command: 'make', description: 'Build' })
    yield tool({ tool: 'terminal', toolCallId: 'build', status: 'completed' })
    yield done
  })
  t.after(() => loop.mock.restore())
  await threadService.add({ threadId: id, messages: [{ id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: 'Build it' }] }] })
  await chat.flush(id)
  const answer = async () => (await threadService.get({ id })).messages.find(({ role }) => role === 'assistant')
  for (let n = 0; n < 200 && !await answer(); n++) await pause(20)
  const reply = await answer()
  assert.deepEqual([replyText(reply!.parts), (reply!.metadata as { failed?: boolean }).failed], ['', undefined])
})

test('a message is answered while a review of background work still runs, and the review is written after it', { timeout: 20000 }, async (t) => {
  const id = 'ag_busyqabt'
  await db.insertInto('agent').values({ id, name: 'Busy', owner_id: actor.id, instructions: '# Busy', model: 'sonnet', net: 26, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  await startDurable()
  t.after(() => stopDurable())
  const review = gate()
  const sessions: string[] = []
  const loop = fakeLoop(async ({ session, text }) => {
    if (chatIn(session) !== id) return 'Busy'
    sessions.push(session)
    if (!text.includes('Backup complete')) return 'Hello back.'
    await review.opened
    return 'The backup is done.'
  })
  t.after(() => loop.mock.restore())
  const said = async () => (await threadService.get({ id })).messages.map((each) => each.parts[0]?.text)
  await main.receive({ kind: 'job', botId: id, jobId: 'job_busy', at: new Date(), legacyThread: id, summary: 'Backup complete' })
  for (let n = 0; n < 200 && !sessions.length; n++) await pause(20)
  await threadService.add({ threadId: id, messages: [{ id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: 'Hello' }] }] })
  await chat.flush(id)
  for (let n = 0; n < 200 && (await said()).length < 2; n++) await pause(20)
  assert.deepEqual(await said(), ['Hello', 'Hello back.'], 'the person did not wait for the review')
  review.open()
  for (let n = 0; n < 200 && (await said()).length < 3; n++) await pause(20)
  assert.deepEqual(await said(), ['Hello', 'Hello back.', 'The backup is done.'])
  assert.equal(new Set(sessions).size, 2, 'the two never write in one conversation at once')
  assert.equal(sessions[1], id)
})

test('an answer about background work shows as it is written, under the ID it is saved with', { timeout: 20000 }, async (t) => {
  const id = 'ag_showqabt'
  await db.insertInto('agent').values({ id, name: 'Shows', owner_id: actor.id, instructions: '# Shows', model: 'sonnet', net: 28, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  await startDurable()
  t.after(() => stopDurable())
  const [checked, written] = [gate(), gate()]
  const loop = fakeLoop(({ session }) => chatIn(session) !== id ? 'Shows' : async function* () {
    yield say('[SIL')
    await checked.opened
    yield say('VER] The backup')
    await written.opened
    yield say(' is done.')
    yield { type: 'done', finish: 'stop', ended: true } as const
  }())
  t.after(() => loop.mock.restore())
  const now = () => threadService.get({ id })
  await main.receive({ kind: 'job', botId: id, jobId: 'job_shows', at: new Date(), legacyThread: id, summary: 'Backup complete' })
  for (let n = 0; n < 200 && !threadService.currentTurn(backgroundOf(id)); n++) await pause(20)
  await pause(100)
  assert.equal((await now()).activeTurn, null, 'it could still have nothing to say')
  checked.open()
  for (let n = 0; n < 200 && !(await now()).activeTurn; n++) await pause(20)
  const { activeTurn, turns: working } = await now()
  assert.deepEqual(working.map((turn) => [turn.agentId, turn.state]), [[id, 'running']])
  const { chunks } = await turns.read({ thread: id, id: activeTurn!, offset: 0, wait: false })
  assert.equal(chunks.find((chunk) => chunk.type === 'start')?.messageId, activeTurn)
  written.open()
  for (let n = 0; n < 200 && (await now()).activeTurn; n++) await pause(20)
  assert.deepEqual((await now()).messages.map((each) => [each.id, replyText(each.parts)]), [[activeTurn, '[SILVER] The backup is done.']])
})

test('a routine that ends quietly never shows what it said on the way', { timeout: 20000 }, async (t) => {
  const id = 'ag_hushqabt'
  await db.insertInto('agent').values({ id, name: 'Hush', owner_id: actor.id, instructions: '# Hush', model: 'sonnet', net: 29, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  await startDurable()
  t.after(() => stopDurable())
  const [said, finish] = [gate(), gate()]
  const loop = fakeLoop(({ session }) => chatIn(session) !== id ? 'Hush' : async function* () {
    yield say('One order failed. Let me look for more.')
    said.open()
    await finish.opened
    yield say('[SILENT]')
    yield { type: 'done', finish: 'stop', ended: true } as const
  }())
  t.after(() => loop.mock.restore())
  await main.receive({ kind: 'routine', botId: id, routineId: 'rt_hush', scheduledAt: new Date(), plan: 'Look for failed orders', claim: async () => true })
  await said.opened
  await pause(100)
  assert.equal((await threadService.get({ id })).activeTurn, null)
  finish.open()
})

test('a review with no words says nothing while the rest of the work still runs or its result waits', { timeout: 20000 }, async (t) => {
  const id = 'ag_wordless'
  await db.insertInto('agent').values({ id, name: 'Quiet', owner_id: actor.id, instructions: '# Quiet', model: 'sonnet', net: 42, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  await startDurable()
  t.after(() => stopDurable())
  const at = new Date()
  const turns: string[] = []
  const loop = fakeLoop(async () => {
    turns.push('turn')
    if (turns.length === 2) await main.receive({ kind: 'job', botId: id, jobId: 'job_three', at, summary: 'Third done' })
    return turns.length < 3 ? '' : 'All three are done.'
  })
  t.after(() => loop.mock.restore())
  const answers = async () => (await db.selectFrom('message').select('body').where('thread_id', '=', id).orderBy('id').execute())
    .map((row) => JSON.parse(row.body)).filter((message) => message.role === 'assistant').map((message) => [replyText(message.parts), !!message.metadata.failed])
  const until = async (count: number) => { for (let n = 0; n < 200 && (await answers()).length < count; n++) await pause(20) }
  for (const jobId of ['job_one', 'job_two', 'job_three']) await main.receive({ kind: 'start', botId: id, jobId, at, description: 'Check', workId: 'wrk_9' })
  await main.receive({ kind: 'job', botId: id, jobId: 'job_one', at, summary: 'First done' })
  await until(1)
  await main.receive({ kind: 'job', botId: id, jobId: 'job_two', at, summary: 'Second done' })
  await until(3)
  assert.deepEqual(await answers(), [['', false], ['', false], ['All three are done.', false]])
})

test('what a bot does about a result shows step by step in the reply that asked for it, stays when it says nothing, and stays above a question while the rest goes below', { timeout: 20000 }, async (t) => {
  const id = 'ag_stepwise'
  await db.insertInto('agent').values({ id, name: 'Steps', owner_id: actor.id, instructions: '# Steps', model: 'sonnet', net: 43, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  await startDurable()
  t.after(() => stopDurable())
  const at = new Date()
  const [read, checked, answered] = [gate(), gate(), gate()]
  const check = (status: string, toolCallId = 'check') => tool({ tool: 'terminal', toolCallId, status, description: 'Check the change' })
  let reviews = 0
  const loop = fakeLoop(({ session, text }) => {
    if (chatIn(session) !== id) return 'Steps'
    if (text.includes('2 + 2')) return answered.opened.then(() => '4')
    const first = ++reviews === 1
    return async function* () {
      yield check('running')
      await (first ? read : checked).opened
      yield check('completed')
      if (!first) {
        yield check('running', 'fix')
        yield check('completed', 'fix')
        yield say('All good.')
      }
      yield done
    }()
  })
  t.after(() => loop.mock.restore())
  const stepsIn = ({ parts }: { parts: unknown[] }) => (parts as { type: string; data?: { calls?: { id: string; status: string }[] } }[]).flatMap(({ type, data }) => type === 'data-work' ? data!.calls!.map((call) => `${call.id} ${call.status}`) : [])
  const now = () => threadService.get({ id })
  const until = async (ready: (thread: Awaited<ReturnType<typeof now>>) => boolean) => { for (let n = 0; n < 200 && !ready(await now()); n++) await pause(20); return now() }
  const asked = { id: threadService.newMessageId(), role: 'user' as const, parts: [{ type: 'text', text: 'Change both parts' }] }
  await threadService.save({ threadId: id, message: asked })
  await threadService.save({ threadId: id, message: { id: threadService.newMessageId(), role: 'assistant', parts: [{ type: 'text', text: 'Codex is on it.' }], metadata: { answered: asked.id, taskId: 'wrk_7' } } })
  for (const jobId of ['job_first', 'job_second']) await main.receive({ kind: 'start', botId: id, jobId, at, description: 'Change', workId: 'wrk_7' })

  await main.receive({ kind: 'job', botId: id, jobId: 'job_first', at, summary: 'First part done' })
  const { activeTurn } = await until((thread) => !!thread.activeTurn)
  const { chunks } = await turns.read({ thread: id, id: activeTurn!, offset: 0, wait: false })
  assert.ok(chunks.some((chunk) => chunk.type === 'data-work'), 'the step is there before any word')
  read.open()
  const quiet = (await until((thread) => thread.messages.length === 3)).messages.at(-1)!
  assert.deepEqual([quiet.id, quiet.parts.map(({ type }) => type)], [activeTurn, ['data-work']], 'its step stays, though it said nothing')

  await main.receive({ kind: 'job', botId: id, jobId: 'job_second', at, summary: 'Second part done' })
  const steps = (await until((thread) => !!thread.activeTurn)).activeTurn
  await inbox.receive({ botId: id, where: id, said: [{ ref: 'sum', at: new Date(), author: actor.email, text: 'What is 2 + 2?', meta: {} }] })
  const meanwhile = await until((thread) => !!thread.activeTurn && thread.activeTurn !== steps)
  assert.notEqual(meanwhile.activeTurn, steps, 'the answer to the question is what streams')
  assert.deepEqual(meanwhile.messages.slice(-2).map(({ id, parts }) => [id === steps, replyText(parts)]), [[true, ''], [false, 'What is 2 + 2?']], 'the step is saved where it was, above the question')
  assert.equal((await turns.read({ thread: id, id: steps!, offset: 0, wait: false })).closed, true, 'and no longer streams')
  answered.open()
  await until((thread) => thread.messages.some(({ parts }) => replyText(parts) === '4'))
  checked.open()
  const last = (await until((thread) => !thread.activeTurn && thread.messages.length === 7)).messages
  assert.deepEqual(last.map(({ parts }) => replyText(parts)), ['Change both parts', 'Codex is on it.', '', '', 'What is 2 + 2?', '4', 'All good.'], 'and the result is told below it')
  assert.deepEqual([stepsIn(last[3]!), stepsIn(last[6]!)], [['check done'], ['fix done']], 'each step shows once')
})

test('a quiet review says nothing while the next command for the same work still runs', { timeout: 20000 }, async (t) => {
  const id = 'ag_quietbot'
  await db.insertInto('agent').values({ id, name: 'Quiet', owner_id: actor.id, instructions: '# Quiet', model: 'sonnet', net: 27, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  await startDurable()
  t.after(() => stopDurable())
  const loop = fakeLoop(async () => '[SILENT]')
  t.after(() => loop.mock.restore())
  const at = new Date()
  const quiet = async () => (await db.selectFrom('message').select('body').where('thread_id', '=', id).orderBy('id').execute())
    .map((row) => JSON.parse(row.body)).filter((message) => message.role === 'assistant').map((message) => message.parts.map((part: { text?: string }) => part.text).join(''))
  const until = async (count: number) => { for (let n = 0; n < 200 && (await quiet()).length < count; n++) await pause(20) }
  for (const jobId of ['job_first', 'job_second']) await main.receive({ kind: 'start', botId: id, jobId, at, description: 'Check', workId: 'wrk_1' })
  await main.receive({ kind: 'job', botId: id, jobId: 'job_first', at, summary: 'First done' })
  await until(1)
  assert.deepEqual(await quiet(), [''])
  await main.receive({ kind: 'job', botId: id, jobId: 'job_second', at, summary: 'Second done' })
  await until(2)
  assert.deepEqual(await quiet(), ['', 'The background work is done. Ask me how it went.'])

  for (const jobId of ['job_third', 'job_fourth']) await main.receive({ kind: 'start', botId: id, jobId, at, description: 'Check', workId: 'wrk_2' })
  await main.receive({ kind: 'job', botId: id, jobId: 'job_third', at, summary: 'Third done' })
  await until(3)
  await main.stopped({ botId: id, by: actor, id: threadService.inboundId({ threadId: id, at, ref: 'job:job_fourth' }) })
  await until(4)
  assert.deepEqual((await quiet()).slice(2), ['', 'The background work is done. Ask me how it went.'], 'stopping the last command still brings the result it was holding back')
})
