import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { UIMessageChunk } from 'ai'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { WAITING } from '@openhut/common/threads/reply.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { gate } from '../../helpers/fake-loop.ts'
import { statusChunk, turns, type TurnEnd, type TurnRun } from '../../../src/server/threads/turns.ts'

await migrate()

const text = (id: string, delta: string): UIMessageChunk[] => [{ type: 'text-start', id }, { type: 'text-delta', id, delta }, { type: 'text-end', id }]

async function read(stream: ReadableStream<UIMessageChunk> | null): Promise<UIMessageChunk[]> {
  assert.ok(stream)
  const chunks: UIMessageChunk[] = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

test('a late subscriber gets every chunk so far, then the rest live, and the stream closes when the turn ends; the end is folded, saved and cleared', async () => {
  const half = gate()
  const go = gate()
  const saved: TurnEnd[] = []
  const done = turns.start({
    id: 'msg_late', thread: 'th_late', botId: 'ag_late',
    run: async ({ write }: TurnRun) => {
      write({ type: 'start', messageId: 'msg_late' })
      for (const chunk of text('t1', 'Hello ')) write(chunk)
      half.open()
      await go.opened
      for (const chunk of text('t2', 'there.')) write(chunk)
    },
    save: async (end) => { saved.push(end) },
  })
  assert.equal(turns.current('th_late'), 'msg_late')
  await half.opened
  const late = read(turns.subscribe({ thread: 'th_late' }))
  go.open()
  await done
  const heard = await late
  assert.deepEqual(heard.flatMap((chunk) => chunk.type === 'text-delta' ? [chunk.delta] : []), ['Hello ', 'there.'])
  assert.equal(saved.length, 1)
  assert.equal(saved[0].failed, false)
  assert.equal(saved[0].message.id, 'msg_late')
  assert.deepEqual(saved[0].message.parts.flatMap((part) => part.type === 'text' ? [part.text] : []), ['Hello ', 'there.'])
  assert.equal(turns.current('th_late'), null)
  assert.equal(turns.subscribe({ thread: 'th_late' }), null)
  assert.equal((await db.selectFrom('turn').select('id').where('id', '=', 'msg_late').execute()).length, 0)
})

test('stop aborts the running turn, and what it said so far is still saved', async () => {
  const started = gate()
  const saved: TurnEnd[] = []
  const done = turns.start({
    id: 'msg_stop', thread: 'th_stop', botId: 'ag_stop',
    run: async ({ write, signal }) => {
      for (const chunk of text('t1', 'Half')) write(chunk)
      started.open()
      await new Promise((resolve) => signal.addEventListener('abort', resolve))
    },
    save: async (end) => { saved.push(end) },
  })
  await started.opened
  turns.stop('th_stop')
  await done
  assert.deepEqual(saved[0].message.parts.flatMap((part) => part.type === 'text' ? [part.text] : []), ['Half'])
})

test('stopping one bot in a shared thread ends only that bot\'s turn', async () => {
  const both = [gate(), gate()]
  const ended: string[] = []
  const run = (botId: string, ready: ReturnType<typeof gate>) => turns.start({
    id: `msg_${botId}`, thread: 'th_pair', botId,
    run: async ({ signal }) => {
      ready.open()
      await new Promise((resolve) => { signal.addEventListener('abort', resolve); setTimeout(resolve, 200) })
      ended.push(`${botId}:${signal.aborted ? 'stopped' : 'ran'}`)
    },
    save: async () => undefined,
  })
  const done = [run('ag_one', both[0]), run('ag_two', both[1])]
  await Promise.all(both.map((each) => each.opened))
  turns.stop('th_pair', 'ag_one')
  await Promise.all(done)
  assert.deepEqual(ended, ['ag_one:stopped', 'ag_two:ran'])
})

test('a stop ends the turn that is running, not the one queued behind it, which starts as soon as the first is over', async () => {
  const first = gate()
  const saved: TurnEnd[] = []
  const busy = turns.start({ id: 'msg_busy', thread: 'th_waits', botId: 'ag_queued', run: async ({ write }) => { write({ type: 'start' }); first.open(); await new Promise((resolve) => setTimeout(resolve, 2000)) }, save: async (end) => { saved.push(end) }, graceMs: 10 })
  await first.opened
  let ran = ''
  const queued = turns.start({ id: 'msg_waits', thread: 'th_waits', botId: 'ag_queued', run: async ({ signal }) => { ran = signal.aborted ? 'stopped' : 'ran' }, save: async () => undefined })
  const started = Date.now()
  turns.stop('th_waits', 'ag_queued')
  await busy
  assert.deepEqual(saved.map(({ failed, hung, reason }) => [failed, hung, reason]), [[false, true, undefined]], 'a stop the bot ignores is still a stop, not a failure')
  await queued
  assert.equal(ran, 'ran')
  assert.ok(Date.now() - started < 1000)
  assert.equal(turns.current('th_waits'), null)
})

test('a reader resumes from its offset: it gets only what it missed, a long poll wakes on the next chunk, and the end reads as closed', async () => {
  const half = gate()
  const go = gate()
  const done = turns.start({
    id: 'msg_read', thread: 'th_read', botId: 'ag_read',
    run: async ({ write }: TurnRun) => {
      for (const chunk of text('t1', 'Hello ')) write(chunk)
      half.open()
      await go.opened
      for (const chunk of text('t2', 'there.')) write(chunk)
    },
    save: async () => undefined,
  })
  await half.opened
  const first = await turns.read({ thread: 'th_read', id: 'msg_read', offset: 0, wait: false })
  assert.deepEqual([first.chunks.length, first.next, first.closed], [3, 3, false])
  const polled = turns.read({ thread: 'th_read', id: 'msg_read', offset: first.next, wait: true })
  go.open()
  const rest = await polled
  assert.deepEqual(rest.chunks.flatMap((chunk) => chunk.type === 'text-delta' ? [chunk.delta] : []), ['there.'])
  await done
  const end = await turns.read({ thread: 'th_read', id: 'msg_read', offset: 6, wait: true })
  assert.deepEqual([end.chunks.length, end.next, end.closed], [0, 6, true])
  assert.deepEqual(await turns.read({ thread: 'th_read', id: 'msg_gone', offset: 4, wait: true }), { chunks: [], next: 4, closed: true })
})

test('a catch-up read sends only the newest copy of each data part, so a long turn\'s work list replays once, not once per change', async () => {
  const done = turns.start({
    id: 'msg_work', thread: 'th_work', botId: 'ag_work',
    run: async ({ write }: TurnRun) => {
      for (const calls of [1, 2, 3]) write({ type: 'data-work', id: 'work', data: { calls } })
      for (const chunk of text('t1', 'Done.')) write(chunk)
    },
    save: async () => undefined,
  })
  await done
  const read = await turns.read({ thread: 'th_work', id: 'msg_work', offset: 0, wait: false })
  assert.deepEqual(read.chunks.map((chunk) => chunk.type === 'data-work' ? chunk.data : chunk.type), [{ calls: 3 }, 'text-start', 'text-delta', 'text-end'])
  assert.equal(read.next, 6)
})

test('a second turn for the same bot in the same thread waits for the first and says so in its stream', async () => {
  const first = gate()
  const order: string[] = []
  const one = turns.start({ id: 'msg_q1', thread: 'th_q', botId: 'ag_q', run: async ({ write }) => { order.push('one'); write({ type: 'start', messageId: 'msg_q1' }); await first.opened; order.push('one done') }, save: async () => undefined })
  const two = turns.start({ id: 'msg_q2', thread: 'th_q', botId: 'ag_q', run: async ({ write }) => { order.push('two'); write({ type: 'start', messageId: 'msg_q2' }) }, save: async () => undefined })
  assert.equal(turns.current('th_q'), 'msg_q1')
  const firstChunks = read(turns.subscribe({ thread: 'th_q', id: 'msg_q1' }))
  const second = read(turns.subscribe({ thread: 'th_q', id: 'msg_q2' }))
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(order, ['one'])
  first.open()
  await Promise.all([one, two])
  assert.deepEqual(order, ['one', 'one done', 'two'])
  assert.deepEqual(await second, [statusChunk(WAITING), statusChunk(''), { type: 'start', messageId: 'msg_q2' }])
  assert.deepEqual(await firstChunks, [{ type: 'start', messageId: 'msg_q1' }])
})

test('one bot\'s threads run side by side: a long turn in a sub-bot thread doesn\'t hold its main chat', async () => {
  const long = gate()
  const order: string[] = []
  const sub = turns.start({ id: 'msg_sub', thread: 'th_sub', botId: 'ag_lanes', run: async () => { order.push('sub'); await long.opened; order.push('sub done') }, save: async () => undefined })
  await new Promise((resolve) => setTimeout(resolve, 10))
  const main = turns.start({ id: 'msg_main', thread: 'ag_lanes', botId: 'ag_lanes', run: async () => { order.push('main') }, save: async () => undefined })
  const heard = read(turns.subscribe({ thread: 'ag_lanes' }))
  await main
  assert.deepEqual(order, ['sub', 'main'])
  assert.ok(!(await heard).some((chunk) => chunk.type === 'data-status' && (chunk.data as { text: string }).text === WAITING))
  long.open()
  await sub
})

test('a failed turn ends its stream with the error and is saved as failed', async () => {
  const saved: TurnEnd[] = []
  const done = turns.start({ id: 'msg_fail', thread: 'th_fail', botId: 'ag_fail', run: async ({ write }) => { for (const chunk of text('t1', 'Hm')) write(chunk); throw new Error('The model failed.') }, save: async (end) => { saved.push(end) } })
  const heard = read(turns.subscribe({ thread: 'th_fail' }))
  await assert.rejects(done, /The model failed/)
  assert.deepEqual((await heard).at(-1), { type: 'error', errorText: 'The model failed.' })
  assert.equal(saved[0].failed, true)
})

test('after a restart, a turn that was cut off is folded from its saved chunks', async () => {
  await db.insertInto('turn').values({ id: 'msg_crash', thread_id: 'th_crash' }).execute()
  await db.insertInto('turn_chunk').values(text('t1', 'Before the crash').map((chunk, seq) => ({ turn_id: 'msg_crash', seq, chunk: JSON.stringify(chunk) }))).execute()
  const found: { thread: string; id: string; text: string[] }[] = []
  await turns.recover(async ({ thread, id, message }) => { found.push({ thread, id, text: message.parts.flatMap((part) => part.type === 'text' ? [part.text] : []) }) })
  assert.deepEqual(found, [{ thread: 'th_crash', id: 'msg_crash', text: ['Before the crash'] }])
  assert.equal((await db.selectFrom('turn_chunk').select('seq').where('turn_id', '=', 'msg_crash').execute()).length, 0)
})

test('a hung turn can\'t hold the thread\'s queue: a stop, the bot stopping or its deadline ends it, and the next turn runs', async () => {
  const saved: TurnEnd[] = []
  const hung = () => new Promise<void>(() => undefined)
  const first = turns.start({ id: 'msg_hung1', thread: 'th_hung1', botId: 'ag_hung', run: hung, save: async (end) => { saved.push(end) }, graceMs: 10 })
  const ran = gate()
  const second = turns.start({ id: 'msg_hung2', thread: 'th_hung1', botId: 'ag_hung', run: async ({ write }) => { for (const chunk of text('t1', 'Here')) write(chunk); ran.open() }, save: async () => undefined })
  const reader = turns.subscribe({ thread: 'th_hung1', id: 'msg_hung2' })?.getReader()
  assert.deepEqual((await reader?.read())?.value, statusChunk(WAITING), 'the queued turn says it waits')
  await reader?.cancel()
  await new Promise((resolve) => setTimeout(resolve, 20))
  turns.stopBot('ag_hung')
  await assert.rejects(first, /stopped responding/)
  await ran.opened
  await second
  assert.equal(turns.current('th_hung1'), null)
  const third = turns.start({ id: 'msg_hung3', thread: 'th_hung3', botId: 'ag_hung', run: hung, save: async () => undefined, deadlineMs: 20, graceMs: 10 })
  await assert.rejects(third, /stopped responding/)
  assert.equal(turns.current('th_hung3'), null)
  assert.deepEqual(saved.map(({ failed, reason }) => [failed, reason]), [[true, 'This reply stopped responding, so OpenHut ended it. Ask again.']])
})

test('each live turn says when it started, queued or running, so a timer reads the same on any device', async () => {
  const ready = gate()
  const release = gate()
  const before = Date.now()
  const start = (id: string) => turns.start({ id, thread: 'th_timed', botId: 'ag_timed', run: async () => { ready.open(); await release.opened }, save: async () => undefined })
  const done = [start('msg_timed1'), start('msg_timed2')]
  await ready.opened
  const states = turns.states('th_timed')
  assert.deepEqual(states.map((each) => each.state), ['running', 'queued'])
  for (const each of states) assert.ok(Date.parse(each.startedAt) >= before && Date.parse(each.startedAt) <= Date.now())
  release.open()
  await Promise.all(done)
})

test('at most maxTurns run at once across bots; the next waits with a status and starts when one ends', async () => {
  const gates = [gate(), gate(), gate()]
  const started: string[] = []
  const runOf = (index: number) => async () => {
    started.push(`ag_cap${index}`)
    await gates[index]?.opened
  }
  const done = [0, 1, 2, 3].map((index) => turns.start({ id: `msg_cap${index}`, thread: `th_cap${index}`, botId: `ag_cap${index}`, run: runOf(index), save: async () => undefined }))
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(started, ['ag_cap0', 'ag_cap1', 'ag_cap2'])
  assert.ok(turns.busy('ag_cap3'))
  assert.ok(turns.any())
  const reader = turns.subscribe({ thread: 'th_cap3' })?.getReader()
  assert.deepEqual((await reader?.read())?.value, statusChunk(WAITING))
  reader?.releaseLock()
  let told = false
  listen(({ name, target }) => { if (name === 'thread.updated' && target?.id === 'th_cap3' && turns.states('th_cap3')[0]?.state === 'running') told = true })
  gates[0]?.open()
  await done[0]
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(started, ['ag_cap0', 'ag_cap1', 'ag_cap2', 'ag_cap3'])
  assert.ok(told, 'the app hears that it started, so its clock leaves the wait out')
  gates[1]?.open()
  gates[2]?.open()
  await Promise.all(done)
  assert.ok(!turns.busy('ag_cap3'))
})

test('maxTurns counts bots, not threads: one bot\'s threads share its slot, so it can\'t crowd out other bots', async () => {
  const hold = gate()
  const started: string[] = []
  const runOf = (name: string) => async () => {
    started.push(name)
    await hold.opened
  }
  const start = (botId: string, thread: string) => turns.start({ id: `msg_${thread}`, thread, botId, run: runOf(thread), save: async () => undefined })
  const done = [start('ag_wide', 'th_wide1'), start('ag_wide', 'th_wide2'), start('ag_wide', 'th_wide3'), start('ag_wide', 'th_wide4'), start('ag_other1', 'th_other1'), start('ag_other2', 'th_other2'), start('ag_other3', 'th_other3')]
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(started, ['th_wide1', 'th_wide2', 'th_wide3', 'th_wide4', 'th_other1', 'th_other2'])
  hold.open()
  await Promise.all(done)
  assert.deepEqual(started.at(-1), 'th_other3')
})

test('failed saves preserve the original inputs until recovery commits', async () => {
  const id = 'msg_unsaved'
  const thread = 'th_retry'
  await assert.rejects(turns.start({ id, thread, botId: 'ag_retry',
    run: async ({ write }) => {
      write({ type: 'start', messageId: id, messageMetadata: { inputIds: ['msg_a'] } })
      for (const chunk of text('answer', 'Already ran')) write(chunk)
    },
    save: async () => { throw Error('could not save') },
  }), /could not save/)
  assert.equal(turns.current(thread), null)
  await turns.recover(async () => { throw Error('still unavailable') })
  const recovered: unknown[] = []
  const recover = () => turns.recover(async ({ message }) => { recovered.push(message.metadata) })
  await recover()
  await recover()
  assert.deepEqual(recovered, [{ inputIds: ['msg_a'] }])
})
