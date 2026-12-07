import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asks } from '../../../src/core/asks.ts'
import { taskAsks } from '../../../src/plugins/tasks/asks.ts'
import { agentService } from '../../../src/server/agents/agent-service.ts'
import { runSet } from '../../../src/server/agents/run-set.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { fakeAgentd, refresh, signIn } from '../../server/agents/signed-in.ts'
import type { Caller } from '../../../src/server/team/identity.ts'
import { appWakes } from '../chat/app-wakes.ts'
import { addPeople } from '../../server/people.ts'

fakeAgentd()
await migrate()
await addPeople([
  { id: 'usr_cdboss0', email: 'boss@example.com', name: 'Boss', role: 'owner', removed_at: null },
  { id: 'usr_cdmoooo', email: 'mo@example.com', name: 'Mo', role: 'member', removed_at: null },
  { id: 'usr_cdbobbb', email: 'bob@example.com', name: 'Bob', role: 'member', removed_at: null },
])
signIn()
runSet.watch()
await refresh()
const mo = { id: 'usr_cdmoooo', email: 'mo@example.com', role: 'member' as const }
const bob = { id: 'usr_cdbobbb', email: 'bob@example.com', role: 'member' as const }
const { told, settled } = appWakes()
const ops = await agentService.create({ actor: mo, name: 'Ops', shared: true })
const diary = await agentService.create({ actor: mo, name: 'Diary' })
await refresh()
const events: string[] = []
listen(({ name, target }) => { if (target?.type === 'ask') events.push(name) })

const CARD = { icon: 'github', title: 'Merge the login fix?', text: 'Checks passed.', actions: [{ label: 'Merge', reply: 'Merge it.' }, { label: 'Wait', reply: 'Wait until Monday.' }] }
const idIn = (text: string) => /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''
const send = async ({ agentId = ops.id, kind = 'send_card', input = CARD as object } = {}) => idIn(await asks.create({ agentId, kind, input, description: 'Needed for the job', origin: { platform: 'api_server', chat_id: agentId } }))
const inboxOf = async (actor: Caller) => (await asks.waiting({ actor })).map((each) => each.id)

test.afterEach(async () => {
  await settled()
  await db.deleteFrom('ask').execute()
  await db.deleteFrom('task').execute()
})

test('a card needs a button, and {draft} needs a draft', async () => {
  await assert.rejects(send({ input: { ...CARD, actions: [] } }), /Every card needs a button/)
  await assert.rejects(send({ input: { ...CARD, actions: [{ label: 'Send', reply: 'Send: {draft}' }] } }), /send a draft too/)
})

test('an action keeps its hint and whether it\'s recommended, and only one is', async () => {
  const actions = [{ label: 'Merge', reply: 'Merge it.', hint: '  Ships it to everyone now.  ', recommended: true }, { label: 'Wait', reply: 'Wait until Monday.' }]
  const id = await send({ input: { ...CARD, actions } })
  const row = await db.selectFrom('ask').select('input').where('id', '=', id).executeTakeFirstOrThrow()
  assert.deepEqual(JSON.parse(row.input).actions, [{ ...actions[0], hint: 'Ships it to everyone now.' }, actions[1]])
  await assert.rejects(send({ input: { ...CARD, actions: actions.map((action) => ({ ...action, recommended: true })) } }), /Recommend one action at most/)
})

test('the agent hears the person\'s reply as it is, and the first answer wins', async () => {
  const id = await send()
  await assert.rejects(asks.approve({ actor: mo, id }), /answer isn't valid/)
  const [first, second] = await Promise.all([asks.approve({ actor: mo, id, answer: { reply: 'Merge it.' } }), asks.decline({ actor: mo, id })])
  assert.deepEqual([first.status, first.note, second.status, second.note], ['done', 'Merge it.', 'done', 'Merge it.'])
  await settled()
  assert.equal(told.filter((each) => each.text.includes('Merge the login fix?')).length, 1)
  assert.match(told.at(-1)!.text, /^mo@example\.com answered "Merge the login fix\?":\n\nMerge it\.\n\nCarry on with the job\./)
  assert.doesNotMatch(told.at(-1)!.text, /Approved/)
})

test('a no with a note asks for a change; a no without one says don\'t ask again', async () => {
  await asks.decline({ actor: mo, id: await send({ kind: 'add_webhook', input: { name: 'Alerts' } }), note: 'Call it Pager' })
  await settled()
  assert.match(told.at(-1)!.text, /Not approved: Add a webhook named Alerts\. They said: "Call it Pager" If they want it done differently, change it and ask again\./)
  assert.doesNotMatch(told.at(-1)!.text, /Don't ask again/)
  await asks.decline({ actor: mo, id: await send() })
  await settled()
  assert.match(told.at(-1)!.text, /^mo@example\.com dismissed "Merge the login fix\?".* Don't ask again/)
})

test('the Inbox has only what\'s for the person and they can answer, newest first', async () => {
  const card = await send()
  const owners = await send({ kind: 'add_webhook', input: { name: 'Alerts' } })
  const secret = await send({ agentId: diary.id })
  const targeted = await send({ agentId: diary.id, kind: 'update_agent', input: { agent: 'Ops', name: 'Operations' } })
  await db.updateTable('ask').set({ created_at: new Date(Date.now() + 60_000) }).where('id', '=', owners).execute()
  assert.equal((await inboxOf(mo))[0], owners)
  assert.deepEqual((await inboxOf(mo)).sort(), [targeted, secret, owners, card].sort())
  assert.deepEqual(await inboxOf(bob), [])
  await db.updateTable('ask').set({ agent_id: ops.id, member_id: bob.id }).where('id', '=', targeted).execute()
  assert.deepEqual(await inboxOf(bob), [], 'Bob asked for it, but only its owner can change Ops')
})

test('until an admin sets GitHub up, a request to connect it is only in the Inbox of an owner who is an admin', async () => {
  const boss = { id: 'usr_cdboss0', email: 'boss@example.com', role: 'owner' as const }
  const admins = await agentService.create({ actor: boss, name: 'Admins' })
  await refresh()
  const github = { kind: 'connect_app', input: { app: 'github' } }
  const members = await send(github)
  const bosss = await send({ ...github, agentId: admins.id })
  const linear = await send({ kind: 'connect_app', input: { app: 'linear' } })
  assert.deepEqual([await inboxOf(mo), await inboxOf(boss)], [[linear], [bosss]])
  assert.ok((await asks.list({ actor: mo, agentId: ops.id })).some((each) => each.id === members), 'the chat still shows it')
  await settings.setGithubApp({ id: 7, slug: 'acme', name: 'acme', owner: 'acme', ownerType: 'Organization', ownerAvatar: '', pem: '', botId: 99 })
  assert.deepEqual((await inboxOf(mo)).sort(), [members, linear].sort())
  await settings.setGithubApp(null)
})

test('remind me later hides it until then, and only someone who can answer may set it', async () => {
  const id = await send({ agentId: diary.id })
  const at = new Date(Date.now() + 60_000).toISOString()
  await assert.rejects(asks.remind({ actor: bob, id, at }), { status: 403 })
  assert.equal((await asks.remind({ actor: mo, id, at })).remindAt, at)
  assert.deepEqual(await inboxOf(mo), [])
  await db.updateTable('ask').set({ remind_at: new Date(Date.now() - 1) }).where('id', '=', id).execute()
  assert.deepEqual(await inboxOf(mo), [id])
  assert.equal(events.at(-1), 'ask.due')
})

test('tasks follow asks: blocked while one is open, then back, with nothing of the ask on the task; a task moved by hand stays', async () => {
  const add = (id: string, thread: string | null, state: 'doing' | 'todo' | 'review' = 'doing') => db.insertInto('task').values({ id, agent_id: ops.id, title: `Task ${id}`, state, origin: null, thread_id: thread, origin_label: 'this chat' }).execute()
  const task = async (id: string) => db.selectFrom('task').select(['state', 'blocked_on']).where('id', '=', id).executeTakeFirstOrThrow()
  await add('tk_here', ops.id)
  await add('tk_there', 'th_elsewhere')
  const first = await send()
  await taskAsks.follow({ askId: first })
  await taskAsks.follow({ askId: first })
  const second = await send({ input: { ...CARD, title: 'Tell the team?' } })
  await taskAsks.follow({ askId: second })
  assert.deepEqual(await task('tk_here'), { state: 'blocked', blocked_on: 'Waiting for an answer' })
  assert.deepEqual((await asks.waiting({ actor: mo })).map((each) => each.task), [{ id: 'tk_here', title: 'Task tk_here' }, { id: 'tk_here', title: 'Task tk_here' }])
  assert.equal((await task('tk_there')).state, 'doing')

  await asks.approve({ actor: mo, id: first, answer: { reply: 'Merge it.' } })
  await taskAsks.follow({ askId: first, actor: mo })
  await taskAsks.follow({ askId: first, actor: mo })
  assert.deepEqual(await task('tk_here'), { state: 'blocked', blocked_on: 'Waiting for an answer' })
  await asks.decline({ actor: mo, id: second })
  await taskAsks.follow({ askId: second, actor: mo })
  assert.deepEqual(await task('tk_here'), { state: 'doing', blocked_on: null })
  const history = await db.selectFrom('task_activity').select(['by_name', 'state', 'text']).where('task_id', '=', 'tk_here').orderBy('created_at').execute()
  assert.deepEqual(history, [{ by_name: 'Ops', state: 'blocked', text: 'Waiting for an answer' }, { by_name: 'Mo', state: 'doing', text: null }])

  const third = await send()
  await taskAsks.follow({ askId: third })
  await db.updateTable('task').set({ state: 'canceled', blocked_on: null }).where('id', '=', 'tk_here').execute()
  await asks.approve({ actor: mo, id: third, answer: { reply: 'Merge it.' } })
  await taskAsks.follow({ askId: third, actor: mo })
  assert.equal((await task('tk_here')).state, 'canceled')

  const only = await send()
  await taskAsks.follow({ askId: only })
  assert.equal((await task('tk_there')).state, 'blocked', 'no task in this thread, so the only one in progress')
  await db.updateTable('ask').set({ expires_at: new Date(0) }).where('id', '=', only).execute()
  await asks.sweep()
  assert.equal(events.at(-1), 'ask.expired')
  await taskAsks.follow({ askId: only })
  assert.equal((await task('tk_there')).state, 'doing')
})
