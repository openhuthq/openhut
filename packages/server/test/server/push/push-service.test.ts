import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { bodyOf, pushService, recipientOf, wants } from '../../../src/server/push/push-service.ts'
import { faceService } from '../../../src/plugins/github/faces.ts'
import { apns, payloadOf, type Alert } from '../../../src/server/integrations/apns/apns.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople([{ id: 'usr_pushown', email: 'own@example.com', role: 'member', removed_at: null }, { id: 'usr_pushask', email: 'ask@example.com', role: 'member', removed_at: null }])
await db.insertInto('agent').values({ id: 'ag_pushone1', name: 'Ops', owner_id: 'usr_pushown', shared: true, instructions: '#', model: 'sonnet', net: 150, channel_key: seal('k'.repeat(48)) }).execute()
const OWNER = { id: 'usr_pushown', email: 'own@example.com', role: 'member' as const }
const ASKER = { id: 'usr_pushask', email: 'ask@example.com', role: 'member' as const }
const on = { on: true, mine: true, routines: true, work: true, agents: {} }
const OWN_DEVICE = 'cd'.repeat(32)
const ASK_DEVICE = 'ab'.repeat(32)
const sent: string[] = []
const alerts: Alert[] = []
mock.method(apns, 'send', async ({ device, alert }: { device: string; alert: Alert }) => { sent.push(device); alerts.push(alert); return 'sent' as const })
await pushService.register({ actor: OWNER, token: OWN_DEVICE })
await pushService.register({ actor: ASKER, token: ASK_DEVICE })
const said = (role: string, metadata: Record<string, unknown>, text = 'Done: the PR is merged.') => ({ role, parts: [{ type: 'text', text }], metadata })

test('who a reply is for', () => {
  assert.deepEqual(recipientOf({ said: [said('assistant', { personId: 'p1' })], owner: 'o' }), { kind: 'mine', personId: 'p1' })
  assert.deepEqual(recipientOf({ said: [said('assistant', { wake: true })], source: 'routine', owner: 'o' }), { kind: 'routines', personId: 'o' })
  assert.deepEqual(recipientOf({ said: [said('assistant', { wake: true })], source: 'webhook', owner: 'o' }), { kind: 'routines', personId: 'o' })
  assert.deepEqual(recipientOf({ said: [said('assistant', {})], owner: 'o' }), { kind: 'routines', personId: 'o' })
  assert.deepEqual(recipientOf({ said: [said('assistant', { wake: true }), said('user', { personId: 'p2' })], owner: 'o' }), { kind: 'work', personId: 'p2' })
})

test('settings and the bot override', () => {
  assert.equal(wants({ settings: on, botId: 'a', kind: 'routines' }), true)
  assert.equal(wants({ settings: { ...on, on: false }, botId: 'a', kind: 'mine' }), false)
  assert.equal(wants({ settings: { ...on, agents: { a: 'mine' } }, botId: 'a', kind: 'routines' }), false)
  assert.equal(wants({ settings: { ...on, mine: false, agents: { a: 'mine' } }, botId: 'a', kind: 'mine' }), true)
  assert.equal(wants({ settings: { ...on, agents: { a: 'off' } }, botId: 'a', kind: 'mine' }), false)
})

test('phone previews show the first readable line of the final reply', () => {
  const preview = (text: string) => bodyOf(said('assistant', {}, text))
  assert.equal(preview('**Fixed**: pricing loads.\nMore'), 'Fixed: pricing loads.')
  assert.equal(preview('---\n\n> - [x] **Merged [PR #42](https://example.com/p_(42))**'), 'Merged PR #42')
  assert.equal(preview('```markdown\n## **Ready** for _review_\n```'), 'Ready for review')
  assert.equal(preview('```sh\necho $BUILD_ID > log.txt\n```'), 'echo $BUILD_ID > log.txt')
  assert.equal(preview('1. ~~Old~~ [**New**](https://example.org) &amp; `foo_bar`'), 'Old New & foo_bar')
  assert.equal(preview('MEDIA:~/draft.png\n![Draft](~/draft.png)   is ready'), 'Draft is ready')
  assert.equal(preview('MEDIA:/opt/data/home/report.pdf'), 'Sent you a message')
  assert.equal(preview('![ ](~/draft.png)\n\nSee [the cut][cut]\n\n[cut]: https://example.org'), 'See the cut')
  assert.equal(bodyOf({ role: 'assistant', parts: [{ type: 'data-asks' }] }), 'Sent you a card')
  assert.equal(bodyOf({ role: 'assistant', parts: [
    { type: 'text', text: 'Checking the build' }, { type: 'data-step' }, { type: 'text', text: '### Build passed' },
  ] }), 'Build passed')
})

test('truncate previews after formatting without splitting emoji', () => {
  const line = 'a'.repeat(178)
  assert.equal(bodyOf(said('assistant', {}, '**' + line + '🎉**')), line + '🎉')
  assert.equal(bodyOf(said('assistant', {}, '**' + line + '👩‍💻 more**')), line + '…')
})

test('pushes an unseen reply once, and not after it was seen', async () => {
  sent.length = 0
  alerts.length = 0
  const face = mock.method(faceService, 'publicUrl', async () => { throw new Error('no face') })
  await db.insertInto('message').values([
    { id: 'msg_push01', thread_id: 'ag_pushone1', body: JSON.stringify(said('user', { personId: 'usr_pushask' }, 'fix pricing')), session: null },
    { id: 'msg_push02', thread_id: 'ag_pushone1', body: JSON.stringify(said('assistant', { personId: 'usr_pushask' }, '**Merged** [PR #42](https://example.com/42)')), session: null },
  ]).execute()
  await pushService.unseen('ag_pushone1')
  assert.deepEqual(sent, ['ab'.repeat(32)])
  assert.equal(alerts[0]?.face, null)
  assert.equal(alerts[0]?.body, 'Merged PR #42')
  face.mock.mockImplementation(async () => 'https://openhut.dev/a/f.png')
  await db.insertInto('message').values({ id: 'msg_push03', thread_id: 'ag_pushone1', body: JSON.stringify(said('assistant', { personId: 'usr_pushask' }, 'Also fixed checkout.')), session: null }).execute()
  await pushService.unseen('ag_pushone1')
  assert.equal(alerts[1]?.face, 'https://openhut.dev/a/f.png')
  sent.pop()
  await db.insertInto('thread_member').values({ thread_id: 'ag_pushone1', email: 'ask@example.com', seen_at: new Date(Date.now() + 1000) }).execute()
  await pushService.unseen('ag_pushone1')
  assert.equal(sent.length, 1)
  assert.equal((await pushService.update({ actor: OWNER, patch: { routines: false, agents: { ag_pushone1: 'off' } } })).agents.ag_pushone1, 'off')
  assert.deepEqual((await pushService.update({ actor: OWNER, patch: { routines: true, agents: { ag_pushone1: null } } })).agents, {})
  face.mock.restore()
})

async function pushes({ threadId, email }: { threadId: string; email: string }): Promise<{ first: string[]; afterSeen: string[] }> {
  sent.length = 0
  await pushService.unseen(threadId)
  const first = [...sent]
  sent.length = 0
  await db.deleteFrom('push_sent').where('thread_id', '=', threadId).execute()
  await db.insertInto('thread_member').values({ thread_id: threadId, email, seen_at: new Date(Date.now() + 1000) })
    .onConflict((oc) => oc.columns(['thread_id', 'email']).doUpdateSet({ seen_at: new Date(Date.now() + 1000) })).execute()
  await pushService.unseen(threadId)
  return { first, afterSeen: [...sent] }
}

async function thread({ id, origin, messages, channel = 'web' }: { id: string; origin: string; messages: Parameters<typeof bodyOf>[0][]; channel?: string }): Promise<string> {
  await db.insertInto('thread').values({ id, agent_id: 'ag_pushone1', title: id, origin: JSON.stringify({ platform: origin }), channel }).execute()
  await db.insertInto('message').values(messages.map((body, n) => ({ id: `msg_000${id}_${n}`, thread_id: id, body: JSON.stringify(body), session: null }))).execute()
  return id
}

test('a routine run pushes its owner', async () => {
  const id = await thread({ id: 'th_pushrout', origin: 'routine', messages: [said('user', { wake: true }, 'run'), said('assistant', { wake: true, answered: 'x' })] })
  assert.deepEqual(await pushes({ threadId: id, email: OWNER.email }), { first: [OWN_DEVICE], afterSeen: [] })
})

test('a webhook alert pushes the owner', async () => {
  const id = await thread({ id: 'th_pushhook', origin: 'webhook', messages: [said('user', { wake: true }, 'alert'), said('assistant', { wake: true, answered: 'x' })] })
  assert.deepEqual(await pushes({ threadId: id, email: OWNER.email }), { first: [OWN_DEVICE], afterSeen: [] })
})

test('a delegated report pushes the person who asked', async () => {
  const id = await thread({ id: 'th_pushdele', origin: 'app', messages: [said('user', { personId: ASKER.id }, 'fix it'), said('user', { wake: true }, 'done'), said('assistant', { wake: true, answered: 'x' })] })
  assert.deepEqual(await pushes({ threadId: id, email: ASKER.email }), { first: [ASK_DEVICE], afterSeen: [] })
})


test('a running coder stays quiet at launch, but a failed start or an approval still alerts', async () => {
  sent.length = 0
  const launch = said('assistant', { personId: ASKER.id }, 'Started the fix.')
  const run = { type: 'data-runs', data: [{ id: 'th_coder', coder: 'codex', title: 'Fix' }] }
  const id = await thread({ id: 'th_launch', origin: 'app', messages: [{ ...launch, parts: [...launch.parts, run] }] })
  await db.insertInto('delegation').values({ thread_id: 'th_coder', parent_id: id, lead_id: 'ag_pushone1', coder: 'codex', status: 'working' }).execute()
  await pushService.unseen(id)
  assert.deepEqual(sent, [])
  await db.updateTable('delegation').set({ status: 'failed' }).where('thread_id', '=', 'th_coder').execute()
  await pushService.unseen(id)
  assert.deepEqual(sent, [ASK_DEVICE])
  await db.updateTable('delegation').set({ status: 'working' }).where('thread_id', '=', 'th_coder').execute()
  const approval = { ...launch, parts: [run, { type: 'data-asks', data: ['ask_1'] }] }
  await db.insertInto('message').values({ id: 'msg_newask', thread_id: id, body: JSON.stringify(approval), session: null }).execute()
  await pushService.unseen(id)
  assert.deepEqual(sent, [ASK_DEVICE, ASK_DEVICE])
})

test('stopped replies and settled or snoozed chats stay quiet', async () => {
  sent.length = 0
  const direct = { personId: ASKER.id }
  await pushService.unseen(await thread({ id: 'th_stopped', origin: 'app', messages: [said('assistant', { ...direct, stopped: true })] }))
  const id = await thread({ id: 'th_snooze', origin: 'app', messages: [said('assistant', direct)] })
  const chat = db.updateTable('thread').where('id', '=', id)
  await chat.set({ archived_at: new Date() }).execute()
  await pushService.unseen(id)
  await chat.set({ archived_at: null }).execute()
  await db.insertInto('thread_member').values({ thread_id: id, email: ASKER.email, archived_at: new Date() }).execute()
  await pushService.unseen(id)
  const member = db.updateTable('thread_member').where('thread_id', '=', id)
  await member.set({ archived_at: null, snoozed_until: new Date(Date.now() + 60_000) }).execute()
  await pushService.unseen(id)
  assert.deepEqual(sent, [])
  await member.set({ snoozed_until: new Date(Date.now() - 1000) }).execute()
  await pushService.unseen(id)
  assert.deepEqual(sent, [ASK_DEVICE])
})

test('a post into a Discord channel pushes the owner, a reply there does not', async () => {
  const id = await thread({ id: 'th_pushdisc', origin: 'discord', channel: 'discord', messages: [said('user', {}, 'hi'), said('assistant', { answered: 'x', delivery: 'pending' })] })
  sent.length = 0
  await pushService.unseen(id)
  assert.deepEqual(sent, [])
  await threadService.post({ threadId: id, botId: 'ag_pushone1', text: 'Deploy failed on main.' })
  assert.deepEqual(await pushes({ threadId: id, email: OWNER.email }), { first: [OWN_DEVICE], afterSeen: [] })
})

test('the same message is pushed once, a person\'s own or a notice never', async () => {
  const id = await thread({ id: 'th_pushonce', origin: 'app', messages: [said('user', { personId: ASKER.id }, 'hi'), said('assistant', { personId: ASKER.id, answered: 'x' })] })
  sent.length = 0
  await pushService.unseen(id)
  await pushService.unseen(id)
  assert.deepEqual(sent, [ASK_DEVICE])
  const mine = await thread({ id: 'th_pushmine', origin: 'app', messages: [said('user', { personId: ASKER.id }, 'hi')] })
  const notice = await thread({ id: 'th_pushnote', origin: 'app', messages: [said('user', { personId: ASKER.id }, 'hi'), said('assistant', { notice: true }, 'Moved to X')] })
  sent.length = 0
  await pushService.unseen(mine)
  await pushService.unseen(notice)
  assert.deepEqual(sent, [])
})

test('the payload carries the bot for the phone to draw its face', () => {
  const alert = { title: 'Ops', body: 'Done', group: 'ag_1', collapse: 'th_1', url: 'https://hut/bots/ag_1/threads/th_1' }
  const payload = payloadOf({ ...alert, face: 'https://openhut.dev/a/f.png' })
  assert.equal(payload.aps['mutable-content'], 1)
  assert.equal(payload.aps['thread-id'], 'ag_1')
  assert.deepEqual(payload.agent, { id: 'ag_1', name: 'Ops', face: 'https://openhut.dev/a/f.png' })
  assert.equal(payload.thread, 'th_1')
  assert.equal(payload.url, alert.url)
  assert.deepEqual(payloadOf({ ...alert, face: null }).agent, { id: 'ag_1', name: 'Ops' })
})

test('quiet findings and private drafts never push, and a routine ignores unrelated Main senders', async () => {
  for (const [id, metadata] of [['th_brief', { briefing: 'Recovered' }], ['th_draft', { privateDraft: true }]] as const) {
    await thread({ id, origin: 'app', messages: [said('assistant', metadata)] })
    assert.deepEqual((await pushes({ threadId: id, email: OWNER.email })).first, [])
  }
  const id = await thread({ id: 'th_mainrun', origin: 'app', messages: [said('user', { personId: ASKER.id }), said('assistant', { mainWork: 'ru_test', routine: 'rt_test' })] })
  assert.deepEqual((await pushes({ threadId: id, email: OWNER.email })).first, [OWN_DEVICE])
})

test('snoozing during the push delay suppresses the alert until the request is due', async () => {
  const id = await thread({ id: 'th_askdelay', origin: 'app', messages: [{ role: 'assistant', parts: [{ type: 'data-asks', data: ['ask_delay'] }] }] })
  await db.insertInto('ask').values({ id: 'ask_delay', agent_id: 'ag_pushone1', input: '{}', kind: 'send_card', title: 'Review?', why: '', origin: '{}', snoozed_until: new Date(Date.now() + 3600_000) }).execute()
  sent.length = 0
  await pushService.unseen(id)
  assert.deepEqual(sent, [])
  await db.updateTable('ask').set({ snoozed_until: null }).where('id', '=', 'ask_delay').execute()
  await pushService.unseen(id)
  assert.deepEqual(sent, [OWN_DEVICE])
})
