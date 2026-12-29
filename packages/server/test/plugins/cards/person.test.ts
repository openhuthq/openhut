import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chosenIn } from '@openhut/common/asks/chosen.ts'
import { asks } from '../../../src/core/asks.ts'
import { botService } from '../../../src/server/bots/bot-service.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
import { addPeople } from '../../server/people.ts'
import { progressService } from '../../../src/plugins/progress/service.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'

fakeAgentd()
await migrate()
const person = (name: string, role: 'owner' | 'member') => ({ id: `usr_pf${name}`, email: `${name}@example.com`, role })
const admin = person('admin', 'owner')
const mo = person('mo', 'member')
const ana = person('ana', 'member')
const bob = person('bob', 'member')
await addPeople([admin, mo, ana, bob].map((each) => ({ ...each, name: each.email, removed_at: null })))
signIn()
await refresh()

let during: ((session: string) => Promise<void>) | undefined
fakeLoop(async ({ session }) => {
  if (session.endsWith('.title')) return undefined
  const work = during
  during = undefined
  await work?.(session)
  return 'Asked.'
})

const ops = await botService.create({ actor: mo, name: 'Ops', shared: true })
const diary = await botService.create({ actor: mo, name: 'Diary' })
await refresh()
const CARD = { title: 'Accept the offer?', text: 'It pays 100.', actions: [{ label: 'Yes', reply: 'Accept it.' }] }
const send = async ({ botId, origin, title = CARD.title }: { botId: string; origin: object; title?: string }) => /ask_[a-z0-9]+/.exec(await asks.create({ botId, kind: 'send_card', input: { ...CARD, title }, description: 'Needed for the job', origin }))?.[0] ?? ''

async function told({ by, botId = ops.id, origin = (session) => ({ platform: 'api_server', chat_id: session }) }: { by: (typeof mo)[]; botId?: string; origin?: (session: string) => object }): Promise<{ id: string; threadId: string }> {
  const threadId = await threadService.open({ botId, title: 'Talk', origin: { platform: 'app', label: 'OpenHut' } })
  let id = ''
  during = async (session) => { id = await send({ botId, origin: origin(session) }) }
  const answer = threadService.answer
  threadService.answer = async () => ({ text: '', saved: false })
  for (const actor of by) {
    const { said } = await threadService.chat({ actor, id: threadId, body: { trigger: 'submit-message', message: { id: `m${actor.id}`, role: 'user', parts: [{ type: 'text', text: 'Any offers?' }] } } })
    await inbox.receive({ botId, where: threadId, said: [said!] })
  }
  threadService.answer = answer
  await threadService.answer({ threadId })
  assert.ok(id)
  return { id, threadId }
}

async function readers(id: string, botId = ops.id): Promise<string[]> {
  const found: string[] = []
  for (const actor of [admin, mo, ana, bob]) {
    const waiting = (await asks.waiting({ actor })).some((each) => each.id === id)
    const listed = (await asks.list({ actor, botId })).some((each) => each.id === id)
    const read = await asks.get({ actor, id }).then(() => true, () => false)
    assert.deepEqual([listed, read], [waiting, waiting], actor.email)
    if (waiting) found.push(actor.email)
  }
  return found
}

test.afterEach(async () => { await db.deleteFrom('ask').execute() })

test('on a shared bot, a card is only for the person whose message it was answering', async () => {
  const { id, threadId } = await told({ by: [ana] })
  assert.deepEqual(await readers(id), [ana.email])
  for (const actor of [admin, mo, bob]) {
    await assert.rejects(asks.approve({ actor, id, answer: { reply: 'No.' } }), { status: 404 })
    await assert.rejects(asks.decline({ actor, id }), { status: 404 })
    assert.notEqual((await threadService.view({ actor, id: threadId })).status, 'needs')
  }
  assert.equal((await threadService.view({ actor: ana, id: threadId })).status, 'needs')
  const other = await told({ by: [bob] })
  assert.notEqual(other.id, id, 'the same question to Bob is his own card')
  assert.deepEqual(await readers(other.id), [bob.email])

  during = async (session) => { other.id = await send({ botId: ops.id, origin: { platform: 'api_server', chat_id: session } }) }
  await asks.approve({ actor: ana, id, answer: { reply: 'A secret number: 4417.' } })
  await threadService.answer({ threadId })
  assert.deepEqual(await readers(other.id), [ana.email], 'the next card after her answer is hers too')
  for (const actor of [admin, mo, bob]) {
    const traces = (await asks.list({ actor, botId: ops.id })).filter((each) => each.id === id)
    assert.deepEqual(traces, [await asks.view({ actor, id })])
    assert.deepEqual(traces.map(({ title, status, answeredBy, yours, form, note }) => ({ title, status, answeredBy, yours, form, note })), [{ title: 'Accept the offer?', status: 'done', answeredBy: ana.email, yours: false, form: undefined, note: null }], 'everybody sees that she answered, not her own words')
    assert.doesNotMatch(JSON.stringify(traces), /4417|It pays 100/)
    assert.doesNotMatch(JSON.stringify(await threadService.get({ actor, id: threadId })), /4417|Accept the offer/)
  }
})

test('when two people write, each gets a turn of their own, so a card is for the one whose turn it is', async () => {
  assert.deepEqual(await readers((await told({ by: [ana, bob] })).id), [ana.email])
})

test('without a person the server saw, the card is for the bot\'s owner', async () => {
  assert.deepEqual(await readers(await send({ botId: ops.id, origin: { platform: 'api_server', chat_id: ops.id } })), [mo.email], 'no turn running')
  await db.deleteFrom('ask').execute()
  assert.deepEqual(await readers(await send({ botId: ops.id, origin: { platform: 'slack', chat_id: 'C1', user_id: 'U1' } })), [mo.email], 'Slack')
})

test('a bot can\'t pick the person: neither an id nor another thread counts', async () => {
  const named = await told({ by: [ana], origin: (session) => ({ platform: 'api_server', chat_id: session, user_id: bob.id, personId: bob.id }) })
  assert.deepEqual(await readers(named.id), [ana.email])
  const elsewhere = await told({ by: [ana], origin: () => ({ platform: 'api_server', chat_id: named.threadId, user_id: bob.id }) })
  assert.deepEqual(await readers(elsewhere.id), [mo.email])
})

test('a private bot\'s asks are only in its owner\'s Inbox, though an admin may still answer an approval', async () => {
  const id = await send({ botId: diary.id, origin: { platform: 'api_server', chat_id: diary.id } })
  assert.deepEqual(await readers(id, diary.id), [mo.email])
  await asks.create({ botId: diary.id, kind: 'add_webhook', input: { name: 'Alerts' }, description: 'Needed for the job', origin: { platform: 'api_server', chat_id: diary.id } })
  assert.deepEqual(await asks.waiting({ actor: admin }), [])
  const [webhook] = (await asks.waiting({ actor: mo })).filter((each) => each.kind === 'add_webhook')
  assert.equal((await asks.decline({ actor: admin, id: webhook!.id })).status, 'declined')
})

test('the answer to a card goes to the job that asked: only the person asked is waited for, and the job stops waiting at once', async () => {
  const jobs = async (actor: typeof mo) => (await threadService.get({ actor, id: ops.id, includeTasks: true })).tasks ?? []
  const origin = (session: string) => ({ platform: 'api_server', chat_id: session })
  let card = ''
  let job = ''
  during = async (session) => {
    job = await threadService.threadFor({ botId: ops.id, origin: origin(session), title: 'Offer letter' })
    const wait = () => progressService.update({ botId: ops.id, origin: origin(session), state: 'needs_you', waiting_on: 'Mo to pick' })
    await assert.rejects(wait(), /No open question belongs to this job\. Ask with send_card first/, 'a job can wait for a person only on a question they can answer')
    card = await send({ botId: ops.id, origin: origin(session) })
    await wait()
  }
  await inbox.receive({ botId: ops.id, where: ops.id, said: [{ ref: 'offer', at: new Date(), author: mo.email, text: 'Please look at the offer they sent over', meta: { personId: mo.id } }] })
  const seenBy = async (actor: typeof mo) => (await jobs(actor)).filter((each) => each.id === job).map(({ title, waiting, waitingFor }) => ({ title, waiting, waitingFor }))
  assert.deepEqual(await seenBy(mo), [{ title: 'Offer letter', waiting: true, waitingFor: mo.email }])
  assert.deepEqual(await seenBy(ana), [{ title: 'Offer letter', waiting: false, waitingFor: mo.email }], 'a teammate is not told it waits for them')

  let atOnce: unknown
  during = async (session) => {
    const [now] = (await jobs(mo)).filter((each) => each.id === job)
    atOnce = [now?.waiting, now?.waitingFor, now?.progress?.state, now?.activeWork]
    await progressService.update({ botId: ops.id, origin: origin(session), state: 'done', steps: [{ text: 'Send it', done: true }] })
  }
  await asks.approve({ actor: mo, id: card, answer: { reply: 'Accept it.' } })
  assert.deepEqual(atOnce, [false, null, 'working', true], 'the job works on again before the bot said anything')
  const [after] = (await jobs(mo)).filter((each) => each.id === job)
  assert.deepEqual([after?.waiting, after?.progress?.state, after?.progress?.steps], [false, 'done', [{ text: 'Send it', done: true }]])
  assert.equal(await db.selectFrom('thread').select('id').where('id', '=', ops.id).where('progress_state', 'is not', null).executeTakeFirst(), undefined, 'the chat itself got no progress')
  assert.equal(((await threadService.messages(ops.id)).at(-1)?.message.metadata as { taskId?: string }).taskId, job)
})

test('a thread that asked from its own chat stops waiting once its last question is answered', async () => {
  const thread = await threadService.open({ botId: ops.id, title: 'Refund for order 4471', origin: { platform: 'webhook', label: 'Stripe' } })
  const origin = { platform: 'api_server', chat_id: thread }
  const cards = [await send({ botId: ops.id, origin }), await send({ botId: ops.id, origin, title: 'Email the customer?' })]
  await db.updateTable('thread').set({ progress_state: 'needs_you', waiting_on: 'Approve the refund' }).where('id', '=', thread).execute()
  const states: (string | null)[] = []
  for (const id of cards) {
    await asks.approve({ actor: mo, id, answer: { reply: 'Accept it.' } })
    states.push((await db.selectFrom('thread').select('progress_state').where('id', '=', thread).executeTakeFirstOrThrow()).progress_state)
  }
  assert.deepEqual(states, ['needs_you', 'working'])
})

test('a card from before cards knew their job still goes to the job whose reply shows it', async () => {
  const origin = (session: string) => ({ platform: 'api_server', chat_id: session })
  let card = ''
  let job = ''
  during = async (session) => {
    job = await threadService.threadFor({ botId: ops.id, origin: origin(session), title: 'Old offer' })
    card = await send({ botId: ops.id, origin: origin(session) })
    await progressService.update({ botId: ops.id, origin: origin(session), state: 'needs_you', waiting_on: 'Mo to pick' })
  }
  await inbox.receive({ botId: ops.id, where: ops.id, said: [{ ref: 'old', at: new Date(), author: mo.email, text: 'Look at the old offer', meta: { personId: mo.id } }] })
  await db.updateTable('ask').set({ about: null }).where('id', '=', card).execute()
  during = async (session) => { await progressService.update({ botId: ops.id, origin: origin(session), state: 'done' }) }
  await asks.approve({ actor: mo, id: card, answer: { reply: 'Accept it.' } })
  const { progress_state: state } = await db.selectFrom('thread').select('progress_state').where('id', '=', job).executeTakeFirstOrThrow()
  assert.equal(state, 'done')
  for (const actor of [mo, ana]) {
    const seen = await asks.view({ actor, id: card })
    const { actions } = seen.input as Pick<typeof CARD, 'actions'>
    assert.deepEqual([chosenIn({ actions, note: seen.note }), seen.answeredBy], ['Yes', mo.email], 'everybody in the chat reads which button was pressed, and by whom')
  }
})
