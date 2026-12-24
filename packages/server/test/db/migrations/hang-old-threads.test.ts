import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hangOldThreads } from '../../../src/db/migrations/hang-old-threads.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople({ id: 'usr_hangownr', email: 'hang@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_hangbots', name: 'Hanger', owner_id: 'usr_hangownr', instructions: '#', model: 'sonnet', net: 90, channel_key: seal('h'.repeat(48)), awake: true }).execute()

const AT = new Date('2026-12-01T08:00:00Z')
const BOT = 'ag_hangbots'
const idAt = (minutes: number, ref: string) => threadService.inboundId({ threadId: 'x', at: new Date(AT.getTime() + minutes * 60_000), ref })
const message = ({ id, thread, role = 'user', text, metadata }: { id: string; thread: string; role?: string; text: string; metadata: Record<string, unknown> }) =>
  db.insertInto('message').values({ id, thread_id: thread, body: JSON.stringify({ id, role, parts: [{ type: 'text', text }], metadata }) }).execute()
const thread = ({ id, title, key = null, origin = { platform: 'app', label: 'OpenHut' } }: { id: string; title: string; key?: string | null; origin?: { platform: string; label: string } }) =>
  db.insertInto('thread').values({ id, agent_id: BOT, title, key, origin: JSON.stringify(origin), created_at: AT }).execute()

test('every old thread hangs on one message in its bot\'s DM, twice over, with no reply lost and no bot woken', async () => {
  await thread({ id: 'th_hangpers', title: 'Fix the page' })
  await message({ id: idAt(0, 'p1'), thread: 'th_hangpers', text: 'please fix the page', metadata: { author: 'hang@example.com', personId: 'usr_hangownr', to: [BOT] } })
  await message({ id: idAt(1, 'p2'), thread: 'th_hangpers', role: 'assistant', text: 'Fixed.', metadata: { answered: idAt(0, 'p1') } })
  await message({ id: idAt(1, 'note'), thread: BOT, role: 'assistant', text: 'Moved to Fix the page', metadata: { notice: true, moved: 'th_hangpers' } })
  await thread({ id: 'th_hangreply', title: 'Handed over' })
  await message({ id: idAt(2, 'r1'), thread: BOT, role: 'assistant', text: '@Other yours', metadata: { moved: 'th_hangreply', handoff: 'done' } })
  await message({ id: idAt(2, 'r2'), thread: 'th_hangreply', role: 'assistant', text: '@Other yours', metadata: {} })
  await thread({ id: 'th_hanghook', title: 'Deploy failed', origin: { platform: 'webhook', label: 'GitHub' } })
  await message({ id: idAt(3, 'h1'), thread: 'th_hanghook', text: 'Webhook wh_1 was just called', metadata: { call: {}, source: {} } })
  await thread({ id: 'th_hangempt', title: 'New thread' })
  await thread({ id: 'th_hangruns', title: 'A run', key: 'run:x:1' })
  await db.insertInto('delegation').values({ thread_id: 'th_hangpers', parent_id: BOT, lead_id: BOT }).execute()

  const state = async () => ({
    dm: (await db.selectFrom('message').select(['id', 'body']).where('thread_id', '=', BOT).orderBy('id').execute()).map((row) => ({ id: row.id, ...JSON.parse(row.body) as { parts: { text: string }[]; metadata: Record<string, unknown> } })),
    roots: Object.fromEntries((await db.selectFrom('thread').select(['id', 'root_id']).where('agent_id', '=', BOT).orderBy('id').execute()).map((row) => [row.id, row.root_id])),
    kept: (await db.selectFrom('message').select('id').where('thread_id', 'like', 'th_hang%').execute()).length,
  })
  await hangOldThreads()
  const once = await state()
  const textOf = (id: string | null | undefined) => once.dm.find((each) => each.id === id)
  assert.equal(textOf(once.roots.th_hangpers)?.parts[0]?.text, 'please fix the page')
  assert.equal(textOf(once.roots.th_hangpers)?.metadata.author, 'hang@example.com')
  assert.equal(once.roots.th_hangreply, idAt(2, 'r1'), 'a reply that moved is the message its thread hangs on')
  assert.deepEqual([textOf(once.roots.th_hanghook)?.parts[0]?.text, textOf(once.roots.th_hanghook)?.metadata.via], ['Deploy failed', 'Webhook · GitHub'])
  assert.equal('th_hangempt' in once.roots, false)
  assert.equal(once.roots.th_hangruns, null)
  assert.deepEqual([once.dm.length, once.kept], [3, 4])
  assert.equal(await db.selectFrom('delegation').select('thread_id').where('lead_id', '=', BOT).executeTakeFirst(), undefined)
  threadService.reread()
  assert.deepEqual((await threadService.outstanding(BOT)).agents, [])
  await hangOldThreads()
  assert.deepEqual(await state(), once)
})
