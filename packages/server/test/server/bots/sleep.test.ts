import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { sleep, WAIT_MS } from '../../../src/server/bots/sleep.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../people.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'

await migrate()
await addPeople([{ id: 'usr_sleepown', email: 'owner@example.com', name: 'Owner', role: 'owner', removed_at: null }])
const BOT = 'ag_sleepnap'
await db.insertInto('agent').values({ id: BOT, name: 'Napper', owner_id: 'usr_sleepown', instructions: '# Napper', model: 'sonnet', net: 91, channel_key: seal('k'.repeat(48)), awake: false }).execute()

const box: string[] = []
agentd.resume = async ({ id }) => { box.push(`resume ${id}`); return { resumed: true } }
agentd.pause = async ({ id }) => { box.push(`pause ${id}`); return { paused: true } }
const events: string[] = []
listen(({ name, target }) => { if (target?.id === BOT) events.push(name) })
fakeLoop(() => 'Hey.')

test('a reply with no tools leaves the computer asleep', async () => {
  const threadId = await threadService.open({ botId: BOT, title: 'Hi', origin: { platform: 'app', label: 'OpenHut' } })
  await threadService.add({ threadId, messages: [{ id: threadService.inboundId({ threadId, at: new Date(), ref: 'hi' }), role: 'user', parts: [{ type: 'text', text: 'Hi' }], metadata: { author: 'owner@example.com', to: [BOT] } }] })
  await threadService.answer({ threadId, botId: BOT })
  assert.equal((await db.selectFrom('agent').select('awake').where('id', '=', BOT).executeTakeFirstOrThrow()).awake, false)
  assert.deepEqual(box, [])
})

test('the computer wakes when work needs it and sleeps three minutes after the last work, and both reach the live board', async () => {
  await sleep.awake(BOT)
  assert.deepEqual(box, [`resume ${BOT}`])
  assert.ok(events.includes('agent.woke'))
  assert.equal(await sleep.check(BOT, { now: Date.now() + 2 * 60_000 }), false, 'two quiet minutes is not enough')
  assert.equal(await sleep.check(BOT, { now: Date.now() + 3 * 60_000 + 1000 }), true)
  assert.deepEqual(box, [`resume ${BOT}`, `pause ${BOT}`])
  assert.ok(events.includes('agent.paused'))
})

test('commands share one slow wake, hear that the computer is still starting, and run once it is up', async (t) => {
  await sleep.pause(BOT)
  box.length = 0
  let up = () => {}
  agentd.resume = async ({ id }) => { box.push(`resume ${id}`); await new Promise<void>((done) => { up = done }); return { resumed: true } }
  const settled = async (work: () => boolean) => { while (!work()) await new Promise((done) => setImmediate(done)) }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = sleep.awake(BOT, 'thread1')
  const second = sleep.awake(BOT, 'thread2')
  await settled(() => box.length === 1)
  assert.ok(sleep.starting(BOT, 'thread1'))
  assert.ok(sleep.starting(BOT, 'thread2'))
  assert.ok(!sleep.starting(BOT, 'other'))
  const told = Promise.all([first, second].map((each) => assert.rejects(each, /still starting/)))
  for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done))
  t.mock.timers.tick(WAIT_MS)
  await told
  t.mock.timers.reset()
  const third = sleep.awake(BOT)
  up()
  await third
  assert.ok(!sleep.starting(BOT, 'thread1'))
  sleep.hold(BOT, 'job1', 600_000)
  assert.equal(await sleep.check(BOT, { now: Date.now() + 190_000 }), false)
  sleep.hold(BOT, 'job1', 0)
  assert.deepEqual(box, [`resume ${BOT}`], 'one wake for all three')
})
