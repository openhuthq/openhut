import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workLine } from '@openhut/common/threads/destination.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { bot, type ChatEvent } from '../../../src/core/bot.ts'
import { asks } from '../../../src/core/asks.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { progressService } from '../../../src/plugins/progress/service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { placedId, threadService } from '../../../src/server/threads/thread-service.ts'
import { turns } from '../../../src/server/threads/turns.ts'
import { addPeople } from '../people.ts'
import { done, fakeLoop, gate, say, tool, type Asked } from '../../helpers/fake-loop.ts'

await migrate()
const maya = { id: 'usr_sharmaya', email: 'maya@example.com', role: 'owner' as const }
const sam = { id: 'usr_sharsamm', email: 'sam@example.com', role: 'member' as const }
await addPeople([{ ...maya, name: 'Maya', removed_at: null }, { ...sam, name: 'Sam', removed_at: null }])

const NAMED = 'A name from the first words'
const heard: string[] = []
let script: (asked: Asked) => AsyncGenerator<ChatEvent>
const answer = async function* () { yield say('Done.'); yield done }
fakeLoop(async function* (asked) {
  if (/\.(title|learn)/.test(asked.session)) { yield say(NAMED); return yield done }
  heard.push(asked.text)
  yield* script(asked)
})
test.beforeEach(() => { heard.length = 0; script = answer })

let bots = 0
let count = 0
async function newBot(): Promise<string> {
  const id = `ag_sharbot${++bots}`
  await db.insertInto('agent').values({ id, name: `Shared ${bots}`, owner_id: maya.id, shared: true, instructions: '# Shared', model: 'sonnet', net: 60 + bots, channel_key: seal('k'.repeat(48)), awake: true }).execute()
  return id
}
async function post({ actor, id, text, replyTo }: { actor: typeof maya | typeof sam; id: string; text: string; replyTo?: string }): Promise<void> {
  const { said, agentId } = await threadService.chat({ actor, id, body: { trigger: 'submit-message', message: { id: `m${++count}`, role: 'user', parts: [{ type: 'text', text }] }, ...replyTo && { replyTo: { kind: 'message', id: replyTo } } } })
  await inbox.receive({ botId: agentId, where: id, said: [said!] })
}
const until = async (ready: () => unknown) => { while (!await ready()) await new Promise((resolve) => setTimeout(resolve, 5)) }
const idle = (id: string) => until(() => !turns.current(id))
const aborted = (signal: AbortSignal) => new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))
type Meta = { answered?: string; answers?: string[]; personId?: string; stopped?: boolean; stoppedBy?: string; failed?: boolean }
const said = async (id: string) => (await threadService.messages(id)).filter(({ message }) => !(message.metadata as { silent?: boolean }).silent).map(({ message }) => ({ id: message.id, role: message.role, text: replyText(message.parts), ...message.metadata as Meta }))
const rows = async (id: string) => (await said(id)).map((each) => each.role === 'user' ? each.text : `${each.stopped ? 'stopped' : 'reply'} to ${each.personId}`)
const origin = (session: string) => ({ platform: 'api_server', chat_id: session })
const working = tool({ tool: 'terminal', toolCallId: 'a', status: 'running' })

test('each person gets a reply of their own: a message from somebody else never joins the running reply, nor waits in one turn with it', async (t) => {
  const id = await newBot()
  const handed: string[] = []
  t.mock.method(bot, 'steer', ({ id: taken }: Parameters<typeof bot.steer>[0]) => { handed.push(taken); return true })
  const step = gate()
  script = async function* (asked) {
    if (!asked.text.includes('clean')) return yield* answer()
    yield working
    await step.opened
    yield tool({ tool: 'terminal', toolCallId: 'a', status: 'completed' })
    for (const taken of handed) yield { type: 'taken', id: taken }
    yield* answer()
  }
  const first = post({ actor: maya, id, text: 'clean the sheet' })
  await until(() => heard.length)
  const others: Promise<void>[] = []
  for (const [actor, text] of [[maya, 'the second tab too'], [maya, 'and the third'], [sam, 'book a room'], [maya, 'and sort it'], [sam, 'for Friday']] as const) {
    const before = (await said(id)).length
    others.push(post({ actor, id, text }))
    await until(async () => (await said(id)).length > before)
  }
  step.open()
  await Promise.all([first, ...others])
  await idle(id)
  assert.equal(handed.length, 2, 'what Maya adds after Sam waits behind him, so nobody is overtaken')
  assert.deepEqual((await said(id)).filter((each) => each.role === 'assistant').map((each) => each.personId), [maya.id, sam.id, maya.id, sam.id])
  assert.deepEqual(heard.map((text) => text.split('wrote:\n').at(-1)), ['clean the sheet', 'book a room', 'and sort it', 'for Friday'])
  assert.doesNotMatch(heard.join('\n'), /Said in this chat since/, 'nothing is told twice')
})

test('Stop ends what runs and what the person who stopped it had waiting; somebody else\'s message still gets its answer', async (t) => {
  const id = await newBot()
  t.mock.method(bot, 'steer', () => false)
  script = async function* (asked) {
    if (!asked.text.includes('long')) return yield* answer()
    yield working
    await aborted(asked.signal)
  }
  const sent = [post({ actor: maya, id, text: 'long work' })]
  await until(() => heard.length)
  for (const [actor, text] of [[sam, 'what is the wifi name'], [maya, 'and one more thing']] as const) {
    const before = (await said(id)).length
    sent.push(post({ actor, id, text }))
    await until(async () => (await said(id)).length > before)
  }
  await threadService.stop({ actor: maya, id })
  await Promise.all(sent)
  await idle(id)
  assert.deepEqual(await rows(id), ['long work', `stopped to ${maya.id}`, 'what is the wifi name', `reply to ${sam.id}`, 'and one more thing', `stopped to ${maya.id}`])
  assert.equal(heard.filter((text) => text.includes('wifi')).length, 1)
})

async function jobOf(id: string) {
  const row = await db.selectFrom('thread').select('id').where('agent_id', '=', id).where('root_id', 'is not', null).executeTakeFirstOrThrow()
  const view = await threadService.view({ actor: maya, id: row.id })
  return { title: view.title, line: workLine({ thread: view }), state: view.progress?.state }
}
const STEPS = [true, true, false, false].map((ticked, index) => ({ text: `Step ${index + 1}`, done: ticked }))

test('a job says Stopped and how far it got only when a person stopped it, Didn’t finish when it broke, and neither once it ran again', async () => {
  const id = await newBot()
  script = async function* (asked) {
    await progressService.update({ botId: id, origin: origin(asked.session), state: 'working', title: 'Check the payouts', steps: STEPS })
    yield working
    await aborted(asked.signal)
  }
  const again = async (end: () => unknown) => {
    const before = heard.length
    const running = db.selectFrom('message').select('id').where('thread_id', '=', id).orderBy('id', 'desc').executeTakeFirst().then(async (last) => {
      if (!last) return post({ actor: maya, id, text: 'check the payouts' })
      await threadService.chat({ actor: maya, id, body: { trigger: 'regenerate-message', messageId: last.id } })
      return chat.flush(id)
    })
    await until(async () => heard.length > before && (await db.selectFrom('thread').select('id').where('agent_id', '=', id).where('progress_state', '=', 'working').executeTakeFirst()))
    await end()
    await running
    await idle(id)
    return jobOf(id)
  }
  const stopped = await again(() => threadService.stop({ actor: maya, id }))
  assert.deepEqual([stopped.title, stopped.state, stopped.line], ['Check the payouts', 'blocked', { state: 'stopped', text: 'Stopped', reason: '2 of 4 steps done' }])

  const broke = await again(() => turns.stopBot(id))
  assert.equal(broke.line?.text, 'Didn’t finish')
  assert.match(broke.line?.reason ?? '', /^The bot’s computer restarted or was disconnected/)
  const last = (await said(id)).at(-1)!
  assert.deepEqual([last.failed, last.stopped], [true, undefined], 'nobody stopped this reply')

  script = answer
  await threadService.chat({ actor: maya, id, body: { trigger: 'regenerate-message', messageId: last.id } })
  await chat.flush(id)
  await idle(id)
  assert.equal((await jobOf(id)).line, undefined, 'it ran again and ended well')
})

test('a message that waits for its own turn is not also told to the turn before it', async (t) => {
  const id = await newBot()
  t.mock.method(bot, 'steer', () => false)
  const step = gate()
  script = async function* (asked) {
    if (asked.text.includes('newsletter')) await asks.create({ botId: id, kind: 'send_card', input: { title: 'Which day?', actions: [{ label: 'Friday', reply: 'Friday.' }] }, description: 'Needed for the job', origin: origin(asked.session) })
    if (asked.text.includes('count')) await step.opened
    yield* answer()
  }
  await post({ actor: maya, id, text: 'send the newsletter' })
  const card = await db.selectFrom('ask').select('id').where('agent_id', '=', id).executeTakeFirstOrThrow()
  const [first] = await said(id)
  const sent: Promise<unknown>[] = [post({ actor: maya, id, text: 'count the rows', replyTo: first!.id })]
  await until(() => heard.length === 2)
  sent.push(asks.approve({ actor: maya, id: card.id, answer: { reply: 'Friday.' } }))
  await until(async () => (await threadService.messages(id)).length === 4)
  sent.push(post({ actor: sam, id, text: 'send the invoice to Acme' }))
  await until(async () => (await threadService.messages(id)).length === 5)
  step.open()
  await Promise.all(sent)
  await idle(id)
  assert.equal(heard.length, 4)
  assert.match(heard[2]!, /Friday\./)
  assert.doesNotMatch(heard[2]!, /invoice/)
  assert.match(heard[3]!, /invoice/)
})

test('after a restart the bot first finishes what it was doing, then hears what was sent while it worked', async () => {
  const id = await newBot()
  const began = Date.now() - 5000
  const at = (ms: number, text: string) => ({ id: threadService.inboundId({ threadId: id, at: new Date(began + ms), ref: text.replaceAll(' ', '') }), role: 'user' as const, parts: [{ type: 'text', text }], metadata: { author: sam.email, personId: sam.id, to: [id] } })
  script = async function* (asked) {
    if (asked.text.includes('restarted')) await asks.create({ botId: id, kind: 'send_card', input: { title: 'Which order?', actions: [{ label: 'By date', reply: 'By date.' }] }, description: 'Needed for the job', origin: origin(asked.session) })
    yield* answer()
  }
  const [first, second] = [at(0, 'sort the rows'), at(2000, 'then mail Lena')]
  await threadService.add({ threadId: id, messages: [first, second] })
  const turn = placedId(began + 1000)
  const chunks = [{ type: 'start', messageId: turn, messageMetadata: { inputIds: [first.id] } }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Half of it.' }, { type: 'text-end', id: 't' }, { type: 'data-work', id: 'work', data: { calls: [{ id: 'c', app: null, tool: 'terminal', kind: 'other', label: 'Sort', past: 'Sorted', ms: 1, status: 'done' }], ms: 1 } }]
  await db.insertInto('turn').values({ id: turn, thread_id: id, agent_id: id }).execute()
  await db.insertInto('turn_chunk').values(chunks.map((chunk, seq) => ({ turn_id: turn, seq, chunk: JSON.stringify(chunk) }))).execute()
  await threadService.recover()
  await idle(id)
  assert.equal(heard.length, 2)
  assert.match(heard[0]!, /OpenHut restarted while you were working/)
  assert.doesNotMatch(heard[0]!, /mail Lena/)
  assert.match(heard[1]!, /mail Lena/)
  assert.equal((await db.selectFrom('ask').select('member_id').where('agent_id', '=', id).executeTakeFirstOrThrow()).member_id, sam.id, 'its question still goes to the person who asked, not to the owner')
})

test('a job keeps the name the bot gave it, also after the chat would name itself', async () => {
  const id = await newBot()
  const named = async (title?: string) => {
    script = async function* (asked) {
      await threadService.threadFor({ botId: id, origin: origin(asked.session), title })
      yield* answer()
    }
    await post({ actor: maya, id, text: 'please look at the offer they sent over' })
    const { id: jobId } = await db.selectFrom('thread').select('id').where('agent_id', '=', id).where('root_id', 'is not', null).orderBy('created_at', 'desc').executeTakeFirstOrThrow()
    return (await threadService.view({ actor: maya, id: jobId })).title
  }
  assert.equal(await named('Offer letter'), 'Offer letter')
  assert.equal(await named(), NAMED, 'only a job without a name gets one')
  const run = await threadService.openRun({ botId: id, parentId: id, title: 'Offer page' })
  await threadService.add({ threadId: run, messages: [{ id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: 'Build the offer page' }] }] })
  assert.equal(await threadService.autoName({ threadId: run }), undefined, 'a Claude Code run too')
})
