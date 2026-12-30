import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { asks } from '../../../src/core/asks.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { routineService } from '../../../src/plugins/inbox/routines.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { inboxService } from '../../../src/plugins/inbox/inbox-service.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
import { runs } from '../../../src/plugins/coders/run.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await settings.setTimeZone('Europe/Berlin')
await addPeople({ id: 'usr_rtnowner', email: 'rtn@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values([
  { id: 'ag_rtnfirst', name: 'Dev', owner_id: 'usr_rtnowner', instructions: '#', model: 'claude:sonnet', net: 61, channel_key: seal('k'.repeat(48)), awake: true },
  { id: 'ag_rtnother', name: 'Ops', owner_id: 'usr_rtnowner', instructions: '#', model: 'claude:sonnet', net: 62, channel_key: seal('k'.repeat(48)), awake: true },
]).execute()
await db.insertInto('channel').values([
  { id: 'ch_rtnteleg', agent_id: 'ag_rtnfirst', kind: 'telegram', status: 'connected', account: '@dev_bot', owner_address: '15550001111', open: true, allowed: '', secrets: '' },
  { id: 'ch_rtnslack', agent_id: 'ag_rtnfirst', kind: 'slack', status: 'connected', account: null, owner_address: '', open: false, allowed: 'C0FINANCE1', secrets: '' },
  { id: 'ch_rtndisco', agent_id: 'ag_rtnother', kind: 'discord', status: 'connected', account: '@ops', owner_address: '', open: false, allowed: '1234567890123456789', secrets: '' },
]).execute()
fakeAgentd()
signIn({ email: 'rtn@example.com' })
await refresh()

const owner = { id: 'usr_rtnowner', email: 'rtn@example.com', role: 'owner' as const }
const app = { platform: 'api_server', chat_id: 'openhut-msg_rtnchat1' }
const telegram = { platform: 'telegram', chat_id: '15550001111', chat_type: 'dm', chat_name: 'Mo' }
const slack = { platform: 'slack', chat_id: 'C0FINANCE1', chat_type: 'group', chat_name: 'finance', thread_id: '1732.1' }
const minutes = (n: number) => new Date(Date.now() + n * 60_000)
const idOf = (reply: string) => /Scheduled (rt_[a-z0-9]+)/.exec(reply)?.[1] ?? ''
const rowOf = (id: string) => db.selectFrom('routine').selectAll().where('id', '=', id).executeTakeFirst()
const botId = 'ag_rtnfirst'
const pending = async (id = botId) => (await threadService.unanswered({ threadId: id, botId: id })).map(each => String(each.message.parts[0].text))
const latest = async (id: string) => (await routineService.list({ actor: owner, botId })).find(row => row.id === id)?.last
const due = async (id: string) => {
  await db.updateTable('routine').set({ next_run_at: minutes(-1) }).where('id', '=', id).execute()
  await inboxService.tick()
}
mock.method(chat, 'flush', async () => {})
type From = { platform: string; chat_id: string }
const answer = async (reply: string | ((from: From) => Promise<string>), id = botId, background = true) => {
  const loop = fakeLoop(({ session }) => typeof reply === 'string' ? reply : reply({ platform: 'api_server', chat_id: session }))
  try {
    assert.ok((await threadService.answer({ threadId: id, botId: id, background })).saved)
  } finally {
    loop.mock.restore()
  }
}

test('a routine needs a chat of the bot\'s own, and one of at or cron', async () => {
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'x', plan: 'y', at: minutes(5).toISOString() } }), /chat you're in/)
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnother', input: { name: 'x', plan: 'y', at: minutes(5).toISOString(), origin: { ...app, chat_id: 'telegram-123' } } }), /chat you're in/)
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'x', plan: 'y', origin: app } }), /either at/)
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'x', plan: 'y', cron: '*/5 * * * *', origin: app } }), /every 15 minutes/)
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'x', plan: 'y', cron: 'nope', origin: app } }), /isn't a cron/)
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'x', plan: 'y', cron: '0,20,40,55,56 * * * *', origin: app } }), /every 15 minutes/)
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'x', plan: 'y', at: '2026-11-28T09:00:00', origin: app } }), /offset/)
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'x', plan: 'y', at: minutes(-10).toISOString(), origin: app } }), /has passed/)
})

test('a routine set up in a channel saves Main as the destination without creating a thread', async () => {
  const botId = 'ag_rtnother'
  const origin = { platform: 'discord', chat_id: '1234567890123456790', chat_type: 'group', chat_name: 'Acme / #on-call' }
  const reply = await routineService.schedule({ botId, input: { name: 'Watch postgres-eu', plan: 'Check slow queries. Post in #on-call.', cron: '0 * * * *', origin } })
  const id = idOf(reply)
  assert.match(reply, /reports in your chat.*post_message.*No end date/)
  assert.deepEqual(JSON.parse((await rowOf(id))!.origin), { platform: 'api_server', chat_id: botId })
  assert.deepEqual(await db.selectFrom('thread').select('id').where('agent_id', '=', botId).execute(), [])
  await routineService.cancel({ botId, id, reason: 'done' })
})

test('a one-time check is consumed with its Main input and cannot create another routine', async () => {
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Check Acme paid', plan: 'Look at Stripe.', at: minutes(1).toISOString(), origin: app } }))
  assert.equal(await latest(id), null)
  await inboxService.tick({ now: minutes(2) })
  assert.equal(await rowOf(id), undefined)
  const [prompt] = await pending()
  assert.match(prompt, /Check Acme paid.*Look at Stripe/)
  assert.match(prompt, /post_message/)
  const origin = { platform: 'api_server', chat_id: botId }
  await answer(async (from) => {
    assert.equal(await routineService.inRun(botId, from), true)
    assert.equal(await routineService.inRun(botId, origin), false)
    assert.equal(await routineService.inRun(botId, { ...origin, chat_id: 'th_other' }), false)
    await assert.rejects(routineService.schedule({ botId, input: { name: 'Copy me', plan: 'again', at: minutes(30).toISOString(), origin: from } }), /can't set up another routine/)
    return 'Acme paid.'
  })
  assert.equal(await routineService.inRun(botId, origin), false)
  assert.deepEqual((await threadService.get({ id: botId })).messages.map(each => each.parts[0].text), ['Acme paid.'])
})

test('a Telegram routine gets its result from Main and leaves unrelated chat turns alone', async () => {
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Chase Acme on #4471', plan: 'Nudge Acme.', cron: '0 10 * * 1-5', origin: telegram } }))
  const routine = (await routineService.list({ actor: owner, botId })).find(each => each.id === id)
  assert.equal(routine?.until && Math.round((Date.parse(routine.until) - Date.now()) / 86_400_000), 90)
  await due(id)
  assert.equal((await latest(id))?.status, 'open')
  assert.equal(await routineService.inRun(botId, slack), false)
  await threadService.add({ threadId: botId, messages: [{ id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: 'Lunch?' }] }] })
  await answer('At noon.', botId, false)
  assert.equal((await latest(id))?.status, 'open')
  await answer('Acme asked for a PO number.')
  const after = await latest(id)
  assert.deepEqual([after?.status, after?.text], ['told', 'Acme asked for a PO number.'])
  assert.ok(new Date((await rowOf(id))!.next_run_at!) > new Date())
  await assert.rejects(routineService.cancel({ botId: 'ag_rtnother', id, reason: 'x' }), { status: 404 })
  assert.equal(await routineService.cancel({ botId, id, reason: 'Paid' }), 'Stopped.')
})

test('settled history and quiet runs preserve the last visible report without creating a task', async () => {
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Watch #finance', plan: 'Check.', cron: '0 9 * * *', origin: slack } }))
  const main = () => threadService.get({ actor: owner, id: botId, includeTasks: true })
  await due(id)
  assert.doesNotMatch((await pending())[0], /Your last post/)
  await answer('Invoice 12 is late.')
  const before = await main()
  assert.equal(before.messages.at(-1)?.parts[0].text, 'Invoice 12 is late.')
  assert.equal(before.tasks?.length ?? 0, 0)
  const saved = await threadService.settleMain({ actor: owner, id: botId, lastMessageId: before.messages.at(-1)!.id })
  assert.equal((await latest(id))?.text, 'Invoice 12 is late.')
  await due(id)
  assert.match((await pending())[0], /Invoice 12 is late/)
  await answer('[SILENT]')
  assert.deepEqual((await main()).messages, [])
  const last = await latest(id)
  assert.deepEqual([last?.status, last?.text], ['quiet', null])
  await due(id)
  assert.match((await pending())[0], /Invoice 12 is late/)
  await answer('Invoice 12 is paid.')
  assert.deepEqual((await main()).messages.map(each => each.parts[0].text), ['Invoice 12 is paid.'])
  assert.deepEqual((await threadService.get({ actor: owner, id: saved.id })).messages, before.messages)
  await routineService.cancel({ botId, id, reason: 'done' })
})

test('moving a routine routes its next run to the new bot without copying old results', async () => {
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Weekly numbers', plan: 'Count.', cron: '0 9 * * *', origin: app } }))
  await due(id)
  await answer('Original bot only.')
  const to = 'ag_rtnother'
  await routineService.move({ id, to })
  await due(id)
  assert.deepEqual(await pending(), [])
  const [prompt] = await pending(to)
  assert.match(prompt, /Weekly numbers/)
  assert.doesNotMatch(prompt, /Original bot only/)
  await answer('Counted.', to)
  await routineService.cancel({ botId: to, id, reason: 'done' })
})

test('a legacy receipt stays readable and its next run belongs to Main', async () => {
  const id = 'rt_oldcheck'
  const threadId = await threadService.open({ botId, key: 'routine:' + id, title: 'Watch receipts', origin: { platform: 'routine', label: 'Watch receipts' } })
  await db.insertInto('routine').values({
    id, agent_id: botId, name: 'Watch receipts', plan: 'Watch.', cron: '0 9 * * *', next_run_at: minutes(-1),
    origin: JSON.stringify({ ...app, chat_id: threadId }),
  }).execute()
  const at = minutes(-60)
  const ref = 'ru_' + id + '_' + at.getTime().toString(36)
  await threadService.add({ threadId, messages: [{
    id: threadService.inboundId({ threadId, at, ref }), role: 'user', parts: [{ type: 'text', text: 'Watch.' }],
    metadata: { routine: id, occurrence: ref, wake: true, outcome: { status: 'told', text: 'Older report.' } },
  }] })
  assert.equal((await latest(id))?.text, 'Older report.')
  const before = await threadService.messages(threadId)
  await inboxService.tick()
  assert.match((await pending())[0], /Older report/)
  await answer('Fresh report.')
  assert.equal((await latest(id))?.text, 'Fresh report.')
  assert.deepEqual(await threadService.messages(threadId), before)
  await routineService.cancel({ botId, id, reason: 'done' })
})

test('only the coder delegated by a scheduled turn inherits unattended approvals', async () => {
  const origin = { ...app, chat_id: botId }
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Run tests', plan: 'Check CI.', at: minutes(1).toISOString(), origin } }))
  await routineService.runNow({ actor: owner, id })
  let worker = ''
  await answer(async (from) => {
    const title = 'Check CI'
    const parentId = await threadService.threadFor({ botId, origin: from, title })
    worker = await runs.start({ botId, parentId, coder: 'codex', title, cwd: '~', flags: [] })
    return 'Running tests.'
  })
  const from = { ...origin, chat_id: worker }
  assert.equal(await routineService.inRun(botId, from), true)
  assert.equal(await routineService.inRun('ag_rtnother', from), false)
  assert.equal(await routineService.inRun(botId, origin), false)
})

test('a decision returns to the original scheduled work and updates the report in Main', async () => {
  const origin = { ...app, chat_id: botId }
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Review name', plan: 'Check name.', cron: '0 9 * * *', origin } }))
  await due(id)
  await answer(async (from) => {
    await asks.create({ botId, kind: 'update_self', input: { name: 'Developer' }, description: 'Clarify the name.', origin: from })
    return 'Rename pending.'
  })
  const ask = await db.selectFrom('ask').select('id').where('agent_id', '=', botId).where('status', '=', 'open').executeTakeFirstOrThrow()
  const { at: _, ...waits } = (await latest(id))!
  assert.deepEqual(waits, { status: 'open', text: 'Rename pending.', waiting: true })
  assert.deepEqual(await asks.inChat({ botId, threadId: 'th_different', since: minutes(-1) }), [])
  await asks.decline({ actor: owner, id: ask.id, note: 'Keep the name' })
  assert.match((await pending())[0], /Keep the name/)
  assert.equal((await latest(id))?.waiting, undefined)
  await answer('The original name stays.')
  assert.equal((await latest(id))?.text, 'The original name stays.')
  await routineService.cancel({ botId, id, reason: 'Done' })
})

test('typing never answers a question from scheduled work, so its button still reports back to the job', async () => {
  const origin = { ...app, chat_id: botId }
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Pick a name', plan: 'Check name.', cron: '0 9 * * *', origin } }))
  await due(id)
  await answer(async (from) => {
    await asks.create({ botId, kind: 'send_card', input: { title: 'Which name should I use?', actions: [{ label: 'Keep', reply: 'Keep the name.' }] }, description: 'Clarify the name.', origin: from })
    return 'I asked which name to use.'
  })
  const ask = await db.selectFrom('ask').select('id').where('agent_id', '=', botId).where('status', '=', 'open').executeTakeFirstOrThrow()
  await inbox.receive({ botId, where: botId, said: [{ ref: 'typed', at: new Date(), author: owner.email, text: 'Keep it', meta: { personId: owner.id } }] })
  assert.deepEqual(await pending(), ['Keep it'])
  await answer('Noted.', botId, false)
  assert.equal((await asks.get({ actor: owner, id: ask.id })).status, 'open')
  await asks.approve({ actor: owner, id: ask.id, answer: { reply: 'Keep the name.' } })
  assert.match((await pending())[0], /^\[Work .*Keep the name\./s)
  await answer('Final report: the name stays.')
  assert.equal((await latest(id))?.text, 'Final report: the name stays.')
  await routineService.cancel({ botId, id, reason: 'Done' })
})

test('until passing ends a routine', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Post in #finance', plan: 'Post.', cron: '0 8 * * *', until: minutes(60 * 24 * 3).toISOString(), origin: slack } }))
  await inboxService.tick({ now: minutes(60 * 24 * 4) })
  assert.equal(await rowOf(id), undefined)
})

test('changing the time zone moves the next run of repeating routines', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Morning note', plan: 'Say hi.', cron: '0 9 * * *', origin: app } }))
  const before = new Date((await rowOf(id))?.next_run_at ?? 0)
  assert.match(await routineService.listForBot({ botId }), /^Times are in Europe\/Berlin\./)
  await routineService.setTimeZone('America/New_York')
  const after = new Date((await rowOf(id))?.next_run_at ?? 0)
  const hour = (date: Date, timeZone: string) => date.toLocaleString('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' })
  assert.equal(hour(before, 'Europe/Berlin'), '09')
  assert.equal(hour(after, 'America/New_York'), '09')
  assert.notEqual(before.getTime(), after.getTime())
  await routineService.setTimeZone('Europe/Berlin')
  await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'done' })
})

test('routines from before the team had a time zone keep their times; new ones and rewritten ones use it', async () => {
  const zoneless = mock.method(settings, 'timeZoneSet', () => false)
  const cron = '0 9 * * *'
  const plan = { botId: 'ag_rtnfirst', input: { name: 'Morning note', plan: 'Say hi.', cron, origin: app } }
  const id = idOf(await routineService.schedule(plan))
  const next = async () => new Date((await rowOf(id))?.next_run_at ?? 0).getTime()
  const before = await next()
  await routineService.setTimeZone('America/New_York')
  zoneless.mock.restore()
  assert.equal(await next(), before)
  assert.match(await routineService.listForBot({ botId: 'ag_rtnfirst' }), /^Times are in America\/New_York\.[^]*0 9 \* \* \* \(cron in Europe\/Berlin\)/)
  assert.match(await routineService.schedule({ ...plan, input: { ...plan.input, plan: 'Say hello.', replaces: id } }), /its cron runs in Europe\/Berlin/)
  assert.equal(await next(), before)
  assert.match(await routineService.schedule({ ...plan, input: { ...plan.input, cron: '30 9 * * *', replaces: id } }), /its cron runs in America\/New_York/)
  await routineService.setTimeZone('Europe/Berlin')
  await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'done' })
})

test('concurrent schedulers consume each due occurrence once and a failed insert leaves it due', async () => {
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Nudge #finance', plan: 'Nudge.', cron: '0 7 * * *', origin: slack } }))
  const before = minutes(-1)
  await db.updateTable('routine').set({ next_run_at: before }).where('id', '=', id).execute()
  const unavailable = mock.method(threadService, 'inboundId', () => { throw Error('cannot build the input') })
  try {
    await routineService.tick(new Date())
    assert.deepEqual((await rowOf(id))?.next_run_at, before)
    assert.deepEqual(await pending(), [])
  } finally {
    unavailable.mock.restore()
  }
  const now = new Date()
  await Promise.all([routineService.tick(now), routineService.tick(now)])
  assert.equal((await pending()).length, 1)
  assert.ok((await rowOf(id))!.next_run_at! > now)
  await answer('Nudged.')
  assert.deepEqual(await pending(), [])
  await routineService.cancel({ botId, id, reason: 'done' })
})

test('run now fires a routine without moving its schedule, once at a time, and only for whoever may edit it', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Weekly site check', plan: 'Check the mock.', cron: '0 9 * * 1', origin: telegram } }))
  const next = (await rowOf(id))?.next_run_at
  await assert.rejects(routineService.runNow({ actor: { id: 'usr_rtnmembr', email: 'm@example.com', role: 'member' }, id }), { status: 403 })
  await assert.rejects(routineService.runNow({ botId: 'ag_rtnother', id }), { status: 404 })
  const started = await routineService.runNow({ actor: owner, id })
  assert.equal(started.last?.status, 'open')
  assert.equal(started.nextRunAt, next && new Date(next).toISOString())
  assert.match((await pending())[0], new RegExp(`Routine ${id}: time for "Weekly site check"`))
  await assert.rejects(routineService.runNow({ actor: owner, id }), { status: 409, message: 'Weekly site check is running now. Wait for this run to finish.' })
  await answer('The mock matches.')
  assert.equal((await routineService.runNow({ botId: 'ag_rtnfirst', id })).last?.status, 'open')
  await answer('Still matches.')
  await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'test' })
})

test('replacing a routine changes it in place and keeps the owner\'s no end date', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Check the site mock', plan: 'Compare.', cron: '0 9 * * 1', origin: telegram } }))
  await routineService.update({ actor: owner, id, until: null })
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnother', input: { name: 'x', plan: 'y', cron: '0 9 * * 1', origin: app, replaces: id } }), { status: 404 })
  const reply = await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Check the site mock and docs', plan: 'Compare, then screenshots.', cron: '0 8 * * 1', until: minutes(60).toISOString(), origin: slack, replaces: id } })
  assert.ok(reply.startsWith('Changed ' + id))
  assert.match(reply, /No end date/)
  const [row] = (await routineService.list({ actor: owner, botId: 'ag_rtnfirst' })).filter((each) => each.name.startsWith('Check the site mock'))
  assert.deepEqual({ id: row.id, name: row.name, plan: row.plan, cron: row.cron, until: row.until }, { id, name: 'Check the site mock and docs', plan: 'Compare, then screenshots.', cron: '0 8 * * 1', until: null })
  const fresh = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'New one', plan: 'p', cron: '0 9 * * 2', origin: app } }))
  assert.ok((await rowOf(fresh))?.until)
  const once = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Once', plan: 'p', at: minutes(30).toISOString(), origin: app } }))
  await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Now weekly', plan: 'p', cron: '0 9 * * 3', origin: app, replaces: once } })
  assert.ok((await rowOf(once))?.until, 'a one-time routine turned repeating gets the usual end date')
  for (const each of [id, fresh, once]) await routineService.cancel({ botId: 'ag_rtnfirst', id: each, reason: 'test' })
})

test('one-time routines have their own cap, so a week of scheduled posts fits beside the repeating ones', async () => {
  const before = await db.selectFrom('routine').select('id').where('agent_id', '=', 'ag_rtnother').execute()
  for (let n = 0; n < 25; n++) await routineService.schedule({ botId: 'ag_rtnother', input: { name: `Post tweet ${n}`, plan: 'Post it.', at: minutes(60 + n).toISOString(), origin: app } })
  const daily = await routineService.schedule({ botId: 'ag_rtnother', input: { name: 'Check the post queue', plan: 'Count what is left.', cron: '0 9 * * *', origin: app } })
  assert.match(daily, /^Scheduled rt_/)
  await db.deleteFrom('routine').where('agent_id', '=', 'ag_rtnother').where('id', 'not in', before.length ? before.map((row) => row.id) : ['none']).execute()
})
