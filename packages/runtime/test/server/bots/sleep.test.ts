import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { sleep } from '../../../src/server/bots/sleep.ts'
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
agentd.processes = async () => ({ processes: [] })
const events: string[] = []
listen(({ name, target }) => { if (target?.id === BOT) events.push(name) })
fakeLoop(() => 'Hey.')

test('a reply with no tools wakes the bot’s computer, and the nap and the wake reach the live board as bot events', async () => {
  const threadId = await threadService.open({ botId: BOT, title: 'Hi', origin: { platform: 'app', label: 'OpenHut' } })
  await threadService.add({ threadId, messages: [{ id: threadService.inboundId({ threadId, at: new Date(), ref: 'hi' }), role: 'user', parts: [{ type: 'text', text: 'Hi' }], metadata: { author: 'owner@example.com', to: [BOT] } }] })
  await threadService.answer({ threadId, botId: BOT })
  for (let tries = 0; tries < 50 && !events.includes('agent.woke'); tries++) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal((await db.selectFrom('agent').select('awake').where('id', '=', BOT).executeTakeFirstOrThrow()).awake, true)
  assert.deepEqual(box, [`resume ${BOT}`])
  assert.ok(events.includes('agent.woke'))

  assert.equal(await sleep.check(BOT, { now: Date.now() + 60 * 60_000 }), true)
  assert.deepEqual(box, [`resume ${BOT}`, `pause ${BOT}`])
  assert.ok(events.includes('agent.paused'))
})
