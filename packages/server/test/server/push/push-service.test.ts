import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { startDurable, stopDurable } from '../../../src/core/durable.ts'
import { bodyOf, pushService } from '../../../src/server/push/push-service.ts'
import { faceService } from '../../../src/plugins/github/faces.ts'
import { apns, type Alert } from '../../../src/server/integrations/apns/apns.ts'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate, query } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { mainTurns } from '../../../src/server/threads/main-work.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople([{ id: 'usr_pushown', email: 'own@example.com', role: 'member', removed_at: null }, { id: 'usr_pushask', email: 'ask@example.com', role: 'member', removed_at: null }])
await db.insertInto('agent').values({ id: 'ag_pushone1', name: 'Ops', owner_id: 'usr_pushown', shared: true, instructions: '#', model: 'sonnet', net: 150, channel_key: seal('k'.repeat(48)) }).execute()
const OWNER = { id: 'usr_pushown', email: 'own@example.com', role: 'member' as const }
const ASKER = { id: 'usr_pushask', email: 'ask@example.com', role: 'member' as const }

const OWN_DEVICE = 'cd'.repeat(32)
const ASK_DEVICE = 'ab'.repeat(32)
const sent: string[] = []
const alerts: Alert[] = []
mock.method(apns, 'send', async ({ device, alert }: { device: string; alert: Alert }) => { sent.push(device); alerts.push(alert); return 'sent' as const })
await pushService.register({ actor: OWNER, token: OWN_DEVICE })
await pushService.register({ actor: ASKER, token: ASK_DEVICE })
const said = (role: string, metadata: Record<string, unknown>, text = 'Done: the PR is merged.') => ({ role, parts: [{ type: 'text', text }], metadata })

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

const save = ({ id, messages }: { id: string; messages: Parameters<typeof bodyOf>[0][] }) =>
  db.insertInto('message').values(messages.map((body, n) => ({ id: `msg_000${id}_${n}`, thread_id: id, body: JSON.stringify(body), session: null }))).execute()

let bots = 0
async function chat(...messages: Parameters<typeof bodyOf>[0][]): Promise<string> {
  const id = `ag_pushbot${++bots}`
  await db.insertInto('agent').values({ id, name: 'Ops', owner_id: OWNER.id, shared: true, instructions: '#', model: 'sonnet', net: 150 + bots, channel_key: seal('k'.repeat(48)) }).execute()
  await save({ id, messages })
  return id
}

async function thread({ id, messages, key, channel = 'web' }: { id: string; messages: Parameters<typeof bodyOf>[0][]; key?: string; channel?: string }): Promise<string> {
  await db.insertInto('thread').values({ id, agent_id: 'ag_pushone1', key, title: id, origin: JSON.stringify({ platform: channel }), channel }).execute()
  await save({ id, messages })
  return id
}

test('a routine run pushes its owner', async () => {
  const id = await chat(said('user', { personId: ASKER.id }), said('user', { wake: true }, 'run'), said('assistant', { wake: true, mainWork: 'ru_test', routine: 'rt_test' }))
  assert.deepEqual(await pushes({ threadId: id, email: OWNER.email }), { first: [OWN_DEVICE], afterSeen: [] })
})

test('a webhook alert pushes the owner', async () => {
  const id = await chat(said('user', { wake: true }, 'alert'), said('assistant', { wake: true, mainWork: 'dl_test' }))
  assert.deepEqual(await pushes({ threadId: id, email: OWNER.email }), { first: [OWN_DEVICE], afterSeen: [] })
})

test('a delegated report pushes the person who asked', async () => {
  const id = await chat(said('user', { personId: ASKER.id }, 'fix it'), said('user', { wake: true }, 'done'), said('assistant', { wake: true, answered: 'x' }))
  assert.deepEqual(await pushes({ threadId: id, email: ASKER.email }), { first: [ASK_DEVICE], afterSeen: [] })
})

test('a task never pushes; its answer pushes once from the chat it was asked in, and opens that chat', async () => {
  const task = await thread({ id: 'th_pushtask', messages: [said('user', { personId: ASKER.id }, 'fix it'), said('assistant', { personId: ASKER.id, answered: 'x' })] })
  sent.length = 0
  alerts.length = 0
  await pushService.unseen(task)
  assert.deepEqual(sent, [])
  const answer = { id: 'msg_push', role: 'assistant' as const, parts: [{ type: 'text', text: 'Main is green.' }], metadata: { agentId: 'ag_pushone1', personId: ASKER.id } }
  const id = await chat(said('user', { personId: ASKER.id }, '@CI Fixer fix it'))
  const copy = mainTurns.copyOf({ reply: answer, taskId: task, lead: id })!
  await threadService.add({ threadId: id, messages: [copy] })
  await db.insertInto('message').values(Array.from({ length: 60 }, (_, n) => ({ id: `msg_q${n}`, thread_id: id, body: JSON.stringify(said('assistant', { notice: true }, 'Stopped "Fix it".')), session: null }))).execute()
  await pushService.unseen(id, copy.id)
  await pushService.unseen(id, copy.id)
  assert.deepEqual(sent, [ASK_DEVICE], 'however many later messages do not swallow it')
  assert.deepEqual([alerts[0]?.body, new URL(alerts[0]!.url).pathname], ['Main is green.', `/bots/${id}`])
})

test('a push still waiting from before the update never announces an answer the update copied', async () => {
  const id = await chat(said('user', { personId: ASKER.id }, '@CI Fixer anything new?'))
  await threadService.add({ threadId: id, messages: [mainTurns.copyOf({ reply: { id: 'msg_old', role: 'assistant', parts: [{ type: 'text', text: 'Nothing new.' }], metadata: { agentId: 'ag_pushone1' } }, taskId: 'th_pushtask', lead: id })!] })
  sent.length = 0
  await pushService.unseen(id)
  assert.deepEqual(sent, [])
})

test('an answer in a saved chat a person carried on still pushes, and opens that chat', async () => {
  const id = await thread({ id: 'th_pushsave', key: 'main:msg_x', messages: [said('user', { personId: ASKER.id }, 'one more thing'), said('assistant', { personId: ASKER.id, answered: 'x' })] })
  alerts.length = 0
  assert.deepEqual(await pushes({ threadId: id, email: ASKER.email }), { first: [ASK_DEVICE], afterSeen: [] })
  assert.equal(new URL(alerts[0]!.url).pathname, `/bots/ag_pushone1/threads/${id}`)
})

test('two answers within the push delay are two pushes', async () => {
  Object.assign(config, { durableInline: false, apns: { host: 'x', team: 'x', keyId: 'x', key: 'x' } })
  await startDurable()
  await pushService.replied('ag_pushone1', 'msg_one')
  await pushService.replied('ag_pushone1', 'msg_two')
  const { rows } = await query<{ data: { messageId: string } }>(`select data from pgboss.job where name = 'push-unseen' order by created_on`)
  assert.deepEqual(rows.map((row) => row.data.messageId), ['msg_one', 'msg_two'])
  await stopDurable()
  Object.assign(config, { durableInline: true, apns: undefined })
})

test('a running coder stays quiet at launch, but a failed start or an approval still alerts', async () => {
  sent.length = 0
  const launch = said('assistant', { personId: ASKER.id }, 'Started the fix.')
  const run = { type: 'data-runs', data: [{ id: 'th_coder', coder: 'codex', title: 'Fix' }] }
  const id = await chat({ ...launch, parts: [...launch.parts, run] })
  await db.insertInto('delegation').values({ thread_id: 'th_coder', parent_id: id, lead_id: id, coder: 'codex', status: 'working' }).execute()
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

test('a reply that only started work says nothing to push', async () => {
  const quiet = { ...said('assistant', { personId: ASKER.id }), parts: [{ type: 'data-work', data: { calls: [], ms: 1 } }] }
  assert.deepEqual((await pushes({ threadId: await chat(quiet), email: ASKER.email })).first, [])
})

test('stopped replies stay quiet', async () => {
  assert.deepEqual((await pushes({ threadId: await chat(said('assistant', { personId: ASKER.id, stopped: true })), email: ASKER.email })).first, [])
})

test('a post into a Discord channel pushes the owner, a reply there does not', async () => {
  const id = await thread({ id: 'th_pushdisc', channel: 'discord', messages: [said('user', {}, 'hi'), said('assistant', { answered: 'x', delivery: 'pending' })] })
  sent.length = 0
  await pushService.unseen(id)
  assert.deepEqual(sent, [])
  await threadService.post({ threadId: id, botId: 'ag_pushone1', text: 'Deploy failed on main.' })
  assert.deepEqual(await pushes({ threadId: id, email: OWNER.email }), { first: [OWN_DEVICE], afterSeen: [] })
})

test('the same message is pushed once, a person\'s own or a notice never', async () => {
  const id = await chat(said('user', { personId: ASKER.id }, 'hi'), said('assistant', { personId: ASKER.id, answered: 'x' }))
  sent.length = 0
  await pushService.unseen(id)
  await pushService.unseen(id)
  assert.deepEqual(sent, [ASK_DEVICE])
  const mine = await chat(said('user', { personId: ASKER.id }, 'hi'))
  const notice = await chat(said('user', { personId: ASKER.id }, 'hi'), said('assistant', { notice: true }, 'Moved to X'))
  sent.length = 0
  await pushService.unseen(mine)
  await pushService.unseen(notice)
  assert.deepEqual(sent, [])
})

test('quiet findings and private drafts never push', async () => {
  for (const metadata of [{ briefing: 'Recovered' }, { privateDraft: true }]) assert.deepEqual((await pushes({ threadId: await chat(said('assistant', metadata)), email: OWNER.email })).first, [])
})

test('snoozing during the push delay suppresses the alert until the request is due', async () => {
  const id = await chat({ role: 'assistant', parts: [{ type: 'data-asks', data: ['ask_delay'] }] })
  await db.insertInto('ask').values({ id: 'ask_delay', agent_id: id, input: '{}', kind: 'send_card', title: 'Review?', why: '', origin: '{}', snoozed_until: new Date(Date.now() + 3600_000) }).execute()
  sent.length = 0
  await pushService.unseen(id)
  assert.deepEqual(sent, [])
  await db.updateTable('ask').set({ snoozed_until: null }).where('id', '=', 'ask_delay').execute()
  await pushService.unseen(id)
  assert.deepEqual(sent, [OWN_DEVICE])
})
