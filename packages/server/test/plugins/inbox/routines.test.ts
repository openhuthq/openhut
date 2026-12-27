import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { routineService } from '../../../src/plugins/inbox/routines.ts'
import { inboxService } from '../../../src/plugins/inbox/inbox-service.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
import { appWakes } from '../chat/app-wakes.ts'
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
const { told: runs, settled } = appWakes({ reply: async () => 'Acme paid #4471.' })
const lastRun = () => runs[runs.length - 1]
const answer = async (text: string) => {
  const threadId = lastRun().threadId ?? ''
  const open = await threadService.unanswered({ threadId, botId: 'ag_rtnfirst' })
  await threadService.closing({ threadId, botId: 'ag_rtnfirst', answered: open[open.length - 1].id, text })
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

test('a routine set up in Discord, Slack or Telegram runs in its own thread in the app, never in that chat', async () => {
  const discord = { platform: 'discord', chat_id: '1234567890123456790', chat_type: 'group', chat_name: 'Acme / #on-call' }
  const reply = await routineService.schedule({ botId: 'ag_rtnother', input: { name: 'Watch postgres-eu', plan: 'Check slow queries. Post in #on-call.', cron: '0 * * * *', origin: discord } })
  assert.match(reply, /Each run reaches you in its own thread in the OpenHut app\. If people should see the result somewhere, the plan says where, and you post it with post_message\. It stops .+ unless the owner turns on No end date at http:\/\/\S+\/bots\/ag_rtnother\/routines\/rt_\w+\.$/)
  const origin = JSON.parse((await rowOf(idOf(reply)))?.origin ?? '{}') as { platform: string; chat_id: string }
  assert.equal(origin.platform, 'api_server')
  const thread = await threadService.get({ id: origin.chat_id })
  assert.deepEqual([thread.title, thread.origin.platform, thread.place, thread.readOnly], ['Watch postgres-eu', 'routine', null, false])
  await db.deleteFrom('routine').where('agent_id', '=', 'ag_rtnother').execute()
})

test('a dashboard routine runs in its thread, says what it found, and a once routine then goes away', async () => {
  const reply = await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Check Acme paid', plan: 'Look at Stripe.', at: minutes(1).toISOString(), origin: app } })
  assert.match(reply, /^Scheduled rt_[a-z0-9]+, next .+\. Each run reaches you in this chat in the OpenHut app\./)
  const id = idOf(reply)
  const [listed] = await routineService.list({ actor: owner, botId: 'ag_rtnfirst' })
  assert.deepEqual({ name: listed.name, stopped: listed.stopped, last: listed.last }, { name: 'Check Acme paid', stopped: null, last: null })
  await inboxService.tick({ now: minutes(2) })
  await settled()
  assert.equal(runs.length, 1)
  assert.match(runs[0].text, /^Routine rt_[a-z0-9]+: time for "Check Acme paid"\. Your plan: Look at Stripe\./)
  assert.match(runs[0].text, /If the plan says to post somewhere, post there with post_message\./)
  assert.match(runs[0].text, /This runs once and ends by itself\.$/)
  assert.doesNotMatch(runs[0].text, /cancel_routine/)
  assert.equal(await rowOf(id), undefined)
})

test('a routine from a chat runs in its own app thread, nothing is served to Hermes, and the bot\'s reply closes the run', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Chase Acme on #4471', plan: 'Nudge Acme.', cron: '0 10 * * 1-5', origin: telegram } }))
  const routine = (await routineService.list({ actor: owner, botId: 'ag_rtnfirst' })).find((each) => each.id === id)
  assert.equal(routine?.until && Math.round((new Date(routine.until).getTime() - Date.now()) / 86_400_000), 90)
  await db.updateTable('routine').set({ next_run_at: minutes(-1) }).where('id', '=', id).execute()
  const before = runs.length
  await inboxService.tick()
  assert.equal(runs.length, before + 1)
  assert.match(lastRun().text, new RegExp(`^Routine ${id}: `))
  assert.equal((await threadService.get({ id: lastRun().threadId ?? '' })).title, 'Chase Acme on #4471')
  assert.equal((await routineService.list({ actor: owner, botId: 'ag_rtnfirst' })).find((each) => each.id === id)?.last?.status, 'open')
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Copy me', plan: 'again', at: minutes(30).toISOString(), origin: slack } }), /can't set up another routine/)
  await answer('Acme asked for a PO number.')
  const after = (await routineService.list({ actor: owner, botId: 'ag_rtnfirst' })).find((each) => each.id === id)
  assert.deepEqual({ status: after?.last?.status, text: after?.last?.text }, { status: 'told', text: 'Acme asked for a PO number.' })
  assert.ok(after?.nextRunAt && new Date(after.nextRunAt) > new Date())
  await assert.rejects(routineService.cancel({ botId: 'ag_rtnother', id, reason: 'x' }), { status: 404 })
  assert.equal(await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'Paid' }), 'Stopped.')
})

test('a new routine result brings its existing thread to the end of Main even after the original link disappeared', async () => {
  const botId = 'ag_rtnfirst'
  const id = idOf(await routineService.schedule({ botId, input: { name: 'Check CRM', plan: 'Check.', cron: '0 9 * * *', origin: app } }))
  const main = () => threadService.get({ actor: owner, id: botId, includeTasks: true })
  const before = await threadService.unanswered({ threadId: botId, botId })
  const run = async (text: string) => {
    await db.updateTable('routine').set({ next_run_at: minutes(-1) }).where('id', '=', id).execute()
    await inboxService.tick()
    await answer(text)
  }
  await run('One follow-up.')
  const threadId = lastRun().threadId!
  const root = (await threadService.get({ id: threadId })).root!
  // A legacy Clear chat kept the root but hid it from the main snapshot.
  await threadService.updateMetadata({ threadId: botId, messageId: root, change: value => ({ ...value, silent: true }) })
  assert.ok(!(await main()).tasks?.some(task => task.id === threadId))
  await run('[SILENT]')
  assert.ok(!(await main()).tasks?.some(task => task.id === threadId))
  await run('Two follow-ups.')
  const restored = await main()
  const task = restored.tasks?.find(task => task.id === threadId)
  assert.equal(task?.preview, 'Two follow-ups.')
  assert.equal(restored.messages.at(-1)?.id, task?.root)
  assert.equal((await routineService.list({ actor: owner, botId })).find(row => row.id === id)?.threadId, threadId)
  await threadService.card({ botId, threadId: botId, part: { type: 'data-test', id: 'later', data: {} } })
  await run('[SILENT]')
  assert.equal((await main()).messages.at(-1)?.role, 'assistant')
  await run('Three follow-ups.')
  const latest = await main()
  assert.equal(latest.messages.at(-1)?.id, latest.tasks?.find(task => task.id === threadId)?.root)
  assert.equal(latest.messages.filter(message => message.parts[0]?.text === 'Check CRM').length, 1)
  assert.equal(latest.tasks?.find(task => task.id === threadId)?.replies, 3)
  assert.deepEqual((await threadService.get({ id: threadId })).messages.map(message => message.role), ['assistant', 'assistant', 'assistant'])
  assert.deepEqual(await threadService.unanswered({ threadId: botId, botId }), before)
  const saved = await threadService.settleMain({ actor: owner, id: botId, lastMessageId: latest.messages.at(-1)!.id })
  assert.equal(saved.savedChat, true)
  assert.deepEqual((await main()).messages, [])
  const previous = () => threadService.get({ actor: owner, id: saved.id, includeTasks: true })
  assert.ok((await previous()).tasks?.some(task => task.id === threadId))
  await run('Four follow-ups.')
  const fresh = await main()
  assert.equal(fresh.messages.length, 1)
  assert.equal(fresh.tasks?.[0]?.id, threadId)
  assert.equal(fresh.tasks?.[0]?.preview, 'Four follow-ups.')
  assert.deepEqual((await previous()).messages, latest.messages)
  await routineService.cancel({ botId, id, reason: 'Done' })
})

test('a quiet run says nothing, and the next run is shown the last post', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Watch #finance', plan: 'Check.', cron: '0 9 * * *', origin: slack } }))
  await db.updateTable('routine').set({ next_run_at: minutes(-1) }).where('id', '=', id).execute()
  await inboxService.tick()
  assert.doesNotMatch(lastRun().text, /Your last post/)
  await answer('Invoice 12 is late.')
  await db.updateTable('routine').set({ next_run_at: minutes(-1) }).where('id', '=', id).execute()
  await inboxService.tick()
  assert.match(lastRun().text, /Your last post: """Invoice 12 is late\."""/)
  assert.match(lastRun().text, /Post only if something changed since your last post/)
  await answer('[SILENT]')
  const row = (await routineService.list({ actor: owner, botId: 'ag_rtnfirst' })).find((each) => each.id === id)
  assert.deepEqual([row?.last?.status, row?.last?.text], ['quiet', null])
  await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'done' })
})

test('a routine handed to another bot runs in a thread of that bot, never in the first bot\'s', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Weekly numbers', plan: 'Count.', cron: '0 9 * * *', origin: app } }))
  const leadNow = async () => {
    const { origin } = await db.selectFrom('routine').select('origin').where('id', '=', id).executeTakeFirstOrThrow()
    return (await db.selectFrom('thread').select('agent_id').where('id', '=', (JSON.parse(origin) as { chat_id: string }).chat_id).executeTakeFirstOrThrow()).agent_id
  }
  assert.equal(await leadNow(), 'ag_rtnfirst')
  await routineService.move({ id, to: 'ag_rtnother' })
  await routineService.move({ id, to: 'ag_rtnother' })
  assert.equal(await leadNow(), 'ag_rtnother')
  await routineService.cancel({ botId: 'ag_rtnother', id, reason: 'done' })
})

test('until passing ends a routine', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Post in #finance', plan: 'Post.', cron: '0 8 * * *', until: minutes(60 * 24 * 3).toISOString(), origin: slack } }))
  await inboxService.tick({ now: minutes(60 * 24 * 4) })
  assert.equal(await rowOf(id), undefined)
})

test('changing the time zone moves the next run of repeating routines', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Morning note', plan: 'Say hi.', cron: '0 9 * * *', origin: app } }))
  const before = new Date((await rowOf(id))?.next_run_at ?? 0)
  assert.match(await routineService.listForBot({ botId: 'ag_rtnfirst' }), /^Times are in Europe\/Berlin\.\n.*GMT\+1/)
  await routineService.setTimeZone('America/New_York')
  const after = new Date((await rowOf(id))?.next_run_at ?? 0)
  assert.equal(before.getUTCHours(), 8)
  assert.equal(after.getUTCHours(), 14)
  await routineService.setTimeZone('Europe/Berlin')
  await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'done' })
})

test('two ticks at once fire a due routine once', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Nudge #finance', plan: 'Nudge.', cron: '0 7 * * *', origin: slack } }))
  await db.updateTable('routine').set({ next_run_at: minutes(-1) }).where('id', '=', id).execute()
  const before = runs.length
  await Promise.all([inboxService.tick(), inboxService.tick()])
  assert.equal(runs.length, before + 1)
  await answer('Nudged.')
  await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'done' })
})

test('run now fires a routine without moving its schedule, once at a time, and only for whoever may edit it', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Weekly site check', plan: 'Check the mock.', cron: '0 9 * * 1', origin: telegram } }))
  const next = (await rowOf(id))?.next_run_at
  await assert.rejects(inboxService.runRoutine({ actor: { id: 'usr_rtnmembr', email: 'm@example.com', role: 'member' }, id }), { status: 403 })
  await assert.rejects(inboxService.runRoutine({ botId: 'ag_rtnother', id }), { status: 404 })
  const started = await inboxService.runRoutine({ actor: owner, id })
  assert.equal(started.last?.status, 'open')
  assert.equal(started.nextRunAt, next && new Date(next).toISOString())
  assert.match(lastRun().text, new RegExp(`Routine ${id}: time for "Weekly site check"`))
  await assert.rejects(inboxService.runRoutine({ actor: owner, id }), { status: 409, message: 'Weekly site check is running now. Wait for this run to finish.' })
  await answer('The mock matches.')
  assert.equal((await inboxService.runRoutine({ botId: 'ag_rtnfirst', id })).last?.status, 'open')
  await answer('Still matches.')
  await routineService.cancel({ botId: 'ag_rtnfirst', id, reason: 'test' })
})

test('replacing a routine changes it in place and keeps its thread and the owner\'s no end date', async () => {
  const id = idOf(await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Check the site mock', plan: 'Compare.', cron: '0 9 * * 1', origin: telegram } }))
  await inboxService.updateRoutine({ actor: owner, id, until: null })
  await assert.rejects(routineService.schedule({ botId: 'ag_rtnother', input: { name: 'x', plan: 'y', cron: '0 9 * * 1', origin: app, replaces: id } }), { status: 404 })
  const reply = await routineService.schedule({ botId: 'ag_rtnfirst', input: { name: 'Check the site mock and docs', plan: 'Compare, then screenshots.', cron: '0 8 * * 1', until: minutes(60).toISOString(), origin: slack, replaces: id } })
  assert.match(reply, new RegExp(`^Changed ${id}, next .+\\. Each run reaches you in this chat in the OpenHut app\\. .+ No end date, as the owner set it\\.$`))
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
