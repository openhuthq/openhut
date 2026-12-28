import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asks } from '../../../src/core/asks.ts'
import { briefing } from '../../../src/plugins/inbox/briefing.ts'
import { botService } from '../../../src/server/bots/bot-service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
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
await refresh()
const mo = { id: 'usr_cdmoooo', email: 'mo@example.com', role: 'member' as const }
const bob = { id: 'usr_cdbobbb', email: 'bob@example.com', role: 'member' as const }
const { told, settled } = appWakes()
const ops = await botService.create({ actor: mo, name: 'Ops', shared: true })
const diary = await botService.create({ actor: mo, name: 'Diary' })
await refresh()
const events: string[] = []
listen(({ name, target }) => { if (target?.type === 'ask') events.push(name) })

const CARD = { icon: 'github', title: 'Merge the login fix?', text: 'Checks passed.', actions: [{ label: 'Merge', reply: 'Merge it.' }, { label: 'Wait', reply: 'Wait until Monday.' }] }
const idIn = (text: string) => /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''
const send = async ({ agentId: botId = ops.id, kind = 'send_card', input = CARD as object } = {}) => idIn(await asks.create({ botId, kind, input, description: 'Needed for the job', origin: { platform: 'api_server', chat_id: botId } }))
const inboxOf = async (actor: Caller) => (await asks.waiting({ actor })).map((each) => each.id)

test.afterEach(async () => {
  await settled()
  await db.deleteFrom('ask').execute()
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

test('the bot hears the person\'s reply as it is, and the first answer wins', async () => {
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
  const targeted = await send({ agentId: diary.id, kind: 'connect_app', input: { app: 'linear', agent: 'Ops' } })
  await db.updateTable('ask').set({ created_at: new Date(Date.now() + 60_000) }).where('id', '=', owners).execute()
  assert.equal((await inboxOf(mo))[0], owners)
  assert.deepEqual((await inboxOf(mo)).sort(), [targeted, secret, owners, card].sort())
  assert.deepEqual(await inboxOf(bob), [])
  await db.updateTable('ask').set({ agent_id: ops.id, member_id: bob.id }).where('id', '=', targeted).execute()
  assert.deepEqual(await inboxOf(bob), [], 'Bob asked for it, but only its owner can change Ops')
})

test('until an admin sets GitHub up, a request to connect it is only in the Inbox of an owner who is an admin', async () => {
  const boss = { id: 'usr_cdboss0', email: 'boss@example.com', role: 'owner' as const }
  const admins = await botService.create({ actor: boss, name: 'Admins' })
  await refresh()
  const github = { kind: 'connect_app', input: { app: 'github' } }
  const members = await send(github)
  const bosss = await send({ ...github, agentId: admins.id })
  const linear = await send({ kind: 'connect_app', input: { app: 'linear' } })
  assert.deepEqual([await inboxOf(mo), await inboxOf(boss)], [[linear], [bosss]])
  assert.ok((await asks.list({ actor: mo, botId: ops.id })).some((each) => each.id === members), 'the chat still shows it')
  await settings.setGithubApp({ id: 7, slug: 'acme', name: 'acme', owner: 'acme', ownerType: 'Organization', ownerAvatar: '', pem: '', botId: 99 })
  assert.deepEqual((await inboxOf(mo)).sort(), [members, linear].sort())
  await settings.setGithubApp(null)
})

test('only the recipient can snooze an open card and a snooze never answers it', async () => {
  const id = await send()
  const before = told.length
  const snoozedUntil = new Date(Date.now() + 3600_000).toISOString()
  await assert.rejects(asks.snooze({ actor: bob, id, snoozedUntil }))
  const saved = await asks.snooze({ actor: mo, id, snoozedUntil })
  assert.equal(saved.status, 'open')
  assert.deepEqual(await inboxOf(mo), [])
  assert.equal((await asks.waiting({ actor: mo, includeSnoozed: true }))[0]?.snoozedUntil, snoozedUntil)
  assert.equal((await asks.waitingBots({ actor: mo })).has(ops.id), false)
  await asks.snooze({ actor: mo, id, snoozedUntil: null })
  assert.equal((await asks.waitingBots({ actor: mo })).has(ops.id), true)
  await settled()
  assert.equal(told.length, before)
  await asks.approve({ actor: mo, id, answer: { reply: 'Wait until Monday.' } })
  await assert.rejects(asks.snooze({ actor: mo, id, snoozedUntil }))
})

test('an approval comes back when its snooze ends and cannot be hidden past expiry', async () => {
  const id = await send({ kind: 'add_webhook', input: { name: 'Alerts' } })
  await db.updateTable('ask').set({ expires_at: new Date(Date.now() + 60_000) }).where('id', '=', id).execute()
  await assert.rejects(asks.snooze({ actor: mo, id, snoozedUntil: new Date(Date.now() + 3600_000).toISOString() }), /expires/)
  await asks.snooze({ actor: mo, id, snoozedUntil: new Date(Date.now() + 30_000).toISOString() })
  await db.updateTable('ask').set({ snoozed_until: new Date(Date.now() - 1000) }).where('id', '=', id).execute()
  assert.equal((await asks.waitingBots({ actor: mo })).has(ops.id), true)
  assert.equal((await asks.view({ actor: mo, id })).status, 'open')
})

test('shared bots show briefings only to their intended reader and exclude drafts', async () => {
  const messages = [
    { briefing: 'Owner only' },
    { briefing: 'For Bob', personId: bob.id },
    { briefing: 'Draft', privateDraft: true },
    { briefing: 'Silent', silent: true },
  ]
  await db.insertInto('message').values(messages.map((metadata, i) => ({
    id: 'msg_brief' + i, thread_id: ops.id, body: JSON.stringify({ role: 'assistant', metadata, parts: [] }),
  }))).execute()
  assert.deepEqual((await briefing.findings(bob)).map(m => m.title), ['For Bob'])
  assert.deepEqual((await briefing.findings(mo)).map(m => m.title), ['Owner only'])
})
