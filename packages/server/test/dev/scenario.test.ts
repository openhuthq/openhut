import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../src/server/platform/db.ts'
import { newId } from '../../src/server/platform/secrets.ts'
import { scenario } from '../../src/dev/scenario.ts'
import { threadService } from '../../src/server/threads/thread-service.ts'
import { fakeAgentd } from '../server/bots/signed-in.ts'

fakeAgentd()
await migrate()

test('acme loads its team (renaming the dev owner), bots, threads, an Inbox card and progress once, through the services', async () => {
  const dev = await db.insertInto('account').values({ id: newId('acc'), email: 'dev@openhut.local' }).returning('id').executeTakeFirstOrThrow()
  await db.insertInto('member').values({ id: newId('usr'), account_id: dev.id, role: 'owner' }).execute()
  await scenario.load('acme')
  await scenario.load('acme')
  const owner = await db.selectFrom('member as m').innerJoin('account as a', 'a.id', 'm.account_id').select(['a.email', 'a.name']).where('m.role', '=', 'owner').execute()
  assert.deepEqual(owner, [{ email: 'maya@acme.example', name: 'Maya' }])
  const bots = await db.selectFrom('agent').select(['id', 'name']).execute()
  assert.deepEqual(bots.map((bot) => bot.name).sort(), ['Growth', 'Ops', 'Sales', 'Support', 'Vesper'])
  const asks = await db.selectFrom('ask').select(['kind', 'title', 'status']).execute()
  assert.deepEqual(asks, [{ kind: 'send_card', title: 'Send the $260 refund for order #4471?', status: 'open' }])
  const states = await db.selectFrom('thread').select(['title', 'progress_state']).where('progress_state', 'is not', null).orderBy('title').execute()
  assert.deepEqual(Object.fromEntries(states.map((row) => [row.title, row.progress_state])), {
    'Check new invoices': 'done',
    'Checkout fails on Safari 18': 'working',
    'Fix checkout hanging on Safari 18': 'done',
    'Fix the Enterprise link on the pricing page': 'working',
    'Northwind follow-up': 'done',
    'Payment failed for Northwind': 'working',
    'Pricing page with $29 and $39 plans': 'in_review',
    'Real screenshots for the changelog': 'working',
    'Refund over $200 for order #4471': 'needs_you',
    'Split the pricing page $29 vs $39': 'done',
    'Take the changelog screenshots': 'working',
  })
  assert.deepEqual((await db.selectFrom('delegation').select('coder').where('coder', 'is not', null).orderBy('coder').execute()).map((row) => row.coder), ['claude', 'claude', 'claude', 'codex'], 'each Claude Code and Codex run is a thread of its own')
  for (const bot of bots) assert.deepEqual((await threadService.outstanding(bot.id)).agents, [], `${bot.name} has nothing left to answer`)
  const ops = bots.find((bot) => bot.name === 'Ops')!
  const { messages: said, updatedAt } = await threadService.get({ id: ops.id })
  assert.equal(updatedAt, new Date(parseInt(said.at(-1)!.id.slice(4, 13), 36)).toISOString(), 'a chat is as old as its last message says')
  assert.equal(said.length, 9, 'its two threads hang on messages here, and each answer is here too')
  assert.ok(said.every((message, index) => index === 0 || message.id > said[index - 1]!.id), 'messages keep their order')
})
