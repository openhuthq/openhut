import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { chat, STOPPED_HOPS, unreachedNote } from '../../../src/plugins/chat/flush.ts'
import { channelService } from '../../../src/plugins/channels/channel-service.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { taggedIn } from '@openhut/common/threads/tag.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { fakeAgentd } from '../../server/bots/signed-in.ts'
import { addPeople } from '../../server/people.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'

fakeAgentd()
await migrate()
await addPeople([{ id: 'usr_hndownr', email: 'mo@example.com', role: 'owner', removed_at: null }, { id: 'usr_hndmembr', email: 'bo@example.com', role: 'member', removed_at: null }])
const bots = [['ag_hndchief', 'Planner', 'a'], ['ag_hndcifix', 'CI Fixer', 'b'], ['ag_hnddbkpr', 'DB Keeper', 'c']] as const
for (const [id, name, key] of bots) await db.insertInto('agent').values({ id, name, owner_id: 'usr_hndownr', instructions: '#', model: 'sonnet', net: 60 + key.charCodeAt(0), channel_key: seal(key.repeat(48)), awake: true, shared: true }).execute()

const replies = new Map<string, (asked: string) => string | Promise<string>>()
const calls: { agentId: string; session: string; asked: string }[] = []
fakeLoop(({ agentId: botId, session, text: asked }) => {
  if (session.endsWith('.title')) return 'Named thread'
  calls.push({ agentId: botId, session, asked })
  return replies.get(botId)?.(asked) ?? `${botId} done.`
})

const said = (ref: string, text: string, meta: Record<string, unknown> = {}) => ({ ref, at: new Date(), author: 'mo@example.com', text, meta })
const replyRows = async (threadId: string) => (await threadService.messages(threadId)).filter((each) => each.message.role === 'assistant').map((each) => [(each.message.metadata as { agentId?: string }).agentId ?? 'lead', (each.message.parts.find((part) => part.type === 'text') as { text?: string } | undefined)?.text ?? ''])
const toldIn = async (dm: string, task: string) => (await threadService.messages(dm)).filter((each) => (each.message.metadata as { mainWork?: string }).mainWork === task).map((each) => each.message.parts.map((part) => part.text ?? '').join(''))
const OWNER = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
const tag = async ({ dm, text }: { dm: string; text: string }) => {
  const { startedIn } = await threadService.chat({ actor: OWNER, id: dm, body: { trigger: 'submit-message', message: { id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text }] } } })
  return startedIn!
}
const webThread = (lead = 'ag_hndchief') => threadService.open({ botId: lead, title: 'New', origin: { platform: 'app', label: 'OpenHut' } })

test('a tag finds bots by name, longest name first, only as a whole word', () => {
  const names = new Map([['a', 'CI'], ['b', 'CI Fixer'], ['c', 'Egg']])
  assert.deepEqual(taggedIn({ text: 'That is @CI Fixer\'s job, not @Eggs or @egg.', names }), ['b', 'c'])
  assert.deepEqual(taggedIn({ text: 'mail ci@example.com', names }), [])
  assert.deepEqual(taggedIn({ text: 'write to mo@CI Fixer or x@egg.dev', names }), [], 'an @ inside a word or an address is no tag')
})

test('web: the lead tags another bot, which answers in the same thread; the thread lists both, and an untagged message still goes to the lead', async () => {
  replies.set('ag_hndchief', () => 'That\'s CI Fixer\'s job. @CI Fixer main is red on migrations/0042, can you take it?')
  replies.set('ag_hndcifix', () => 'On it. Fix PR #17914 is up.')
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ botId: 'ag_hndchief', where: id, said: [said('w1', 'can you fix the CI?')] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief', 'ag_hndcifix'])
  assert.equal(calls[1].session, id, 'each bot keeps its own Hermes session, named by the thread')
  assert.match(calls[1].asked, /Planner wrote:\n.*@CI Fixer main is red/s)
  assert.deepEqual(await replyRows(id), [['lead', 'That\'s CI Fixer\'s job. @CI Fixer main is red on migrations/0042, can you take it?'], ['ag_hndcifix', 'On it. Fix PR #17914 is up.']])
  const thread = await threadService.get({ id })
  assert.deepEqual([thread.lead, thread.members], ['ag_hndchief', ['ag_hndchief', 'ag_hndcifix']])
  const reply = (await threadService.messages(id)).find((each) => each.message.role === 'assistant')?.message.metadata
  assert.deepEqual(reply, { answered: (reply as { answered?: string } | undefined)?.answered, hops: 1, by: 'mo@example.com', handoff: 'done', to: ['ag_hndcifix'], mentions: [{ id: 'ag_hndcifix', kind: 'agent', name: 'CI Fixer' }] })
  calls.length = 0
  replies.set('ag_hndchief', () => 'Thanks.')
  await inbox.receive({ botId: 'ag_hndchief', where: id, said: [said('w2', 'great')] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'], 'the untagged message goes to the lead only')
  replies.clear()
})

test('a DM reply that tags another bot starts work on the person\'s message, once, and the DM shows both bots\' words', async () => {
  replies.set('ag_hnddbkpr', () => '@CI Fixer the migration is yours.')
  replies.set('ag_hndcifix', () => 'On it.')
  calls.length = 0
  await inbox.receive({ botId: 'ag_hnddbkpr', where: 'ag_hnddbkpr', said: [said('mm1', 'why is migrations/0042 failing?')] })
  const owner = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
  const [root] = await threadService.messages('ag_hnddbkpr')
  const mine = async () => (await threadService.list({ actor: owner })).filter((each) => each.root === root!.id)
  const [thread] = await mine()
  assert.ok(thread)
  assert.deepEqual([thread.title, thread.lead, thread.replies], ['Named thread', 'ag_hnddbkpr', 2])
  assert.deepEqual(await replyRows(thread.id), [['lead', '@CI Fixer the migration is yours.'], ['ag_hndcifix', 'On it.']])
  assert.deepEqual((await threadService.get({ id: 'ag_hnddbkpr' })).members, ['ag_hnddbkpr'], 'a copied answer adds nobody to the chat')
  assert.deepEqual(await replyRows('ag_hnddbkpr'), [['lead', '@CI Fixer the migration is yours.'], ['ag_hndcifix', 'On it.']])
  assert.deepEqual(calls.map((call) => [call.agentId, call.session]), [['ag_hnddbkpr', 'ag_hnddbkpr'], ['ag_hndcifix', thread.id]])
  await chat.sweep()
  assert.deepEqual([(await mine()).length, (await replyRows(thread.id)).length, (await replyRows('ag_hnddbkpr')).length], [1, 2, 2], 'a sweep moves nothing twice')
  replies.clear()
})

test('a tagged bot\'s answer shows in the DM once, with its own name, answers nothing else there and wakes no bot', async () => {
  const dm = 'ag_hndchief'
  const owner = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
  replies.set('ag_hndcifix', () => 'Main is green again.')
  const id = threadService.newMessageId()
  const { startedIn } = await threadService.chat({ actor: owner, id: dm, body: { trigger: 'submit-message', message: { id, role: 'user', parts: [{ type: 'text', text: '@CI Fixer is main green?' }] } } })
  const pending = threadService.newMessageId()
  await threadService.add({ threadId: dm, messages: [{ id: pending, role: 'user', parts: [{ type: 'text', text: 'and plan the launch' }], metadata: { author: owner.email } }] })
  const before = await replyRows(dm)
  calls.length = 0
  await chat.flush(startedIn!)
  await threadService.tellMain(startedIn!)
  assert.deepEqual((await replyRows(dm)).slice(before.length), [['ag_hndcifix', 'Main is green again.']])
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndcifix'])
  const copy = (await threadService.messages(dm)).at(-1)!
  assert.deepEqual(copy.message.metadata, { agentId: 'ag_hndcifix', mainWork: startedIn, mainAnswers: [], taskId: startedIn, fileThreadId: startedIn, by: owner.email, personId: owner.id })
  assert.deepEqual((await threadService.unanswered({ threadId: dm, botId: dm })).map((each) => each.id), [pending], 'the lead still owes its own answer')
  assert.deepEqual((await threadService.outstanding(dm)).agents, [dm])
  calls.length = 0
  await chat.flush(dm)
  assert.deepEqual(calls.map((call) => call.agentId), [dm])
  assert.match(calls[0]!.asked, /CI Fixer: Main is green again\./, 'the lead knows what the other bot said')
  replies.clear()
})

test('a bot tagged again in the DM knows what was said there before, except private notes', async () => {
  const dm = 'ag_hndchief'
  const actor = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
  const tag = async (text: string) => {
    const { startedIn } = await threadService.chat({ actor, id: dm, body: { trigger: 'submit-message', message: { id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text }] } } })
    await chat.flush(startedIn!)
  }
  replies.set('ag_hndcifix', () => 'The flaky test is gone.')
  await tag('@CI Fixer look at the flaky test')
  await threadService.add({ threadId: dm, messages: [{ id: threadService.newMessageId(), role: 'assistant', parts: [{ type: 'text', text: 'Private draft.' }], metadata: { privateDraft: true } }] })
  calls.length = 0
  await tag('@CI Fixer was it the clock?')
  const [{ asked }] = calls
  assert.match(asked, /Earlier in this chat:.*@CI Fixer look at the flaky test.*You: The flaky test is gone\..*Now:.*was it the clock\?/s)
  assert.ok(!asked.includes('Private draft.'))
  replies.clear()
})

test('two messages to one task get both answers in the DM, and a turn with no words says so', async () => {
  const id = await webThread()
  const ask = (ref: string, ago: number) => ({ id: threadService.inboundId({ threadId: id, at: new Date(Date.now() - ago), ref }), role: 'user' as const, parts: [{ type: 'text', text: ref }], metadata: { author: 'mo@example.com' } })
  const [first, second] = [ask('q1', 3000), ask('q2', 1000)]
  await threadService.add({ threadId: id, messages: [first, { id: threadService.inboundId({ threadId: id, at: new Date(Date.now() - 2000), ref: 'a1' }), role: 'assistant', parts: [{ type: 'text', text: 'First answer.' }], metadata: { answered: first.id } }, second] })
  await threadService.tellMain(id)
  replies.set('ag_hndchief', () => '')
  await chat.flush(id)
  assert.deepEqual(await toldIn('ag_hndchief', id), ['First answer.', 'Planner ended its turn without an answer. Ask again.'])
  replies.clear()
})

test('retrying a tagged bot\'s failed answer in the DM runs that bot again and replaces the answer', async () => {
  const dm = 'ag_hndchief'
  const owner = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
  replies.set('ag_hndcifix', () => 'First try.')
  const { startedIn } = await threadService.chat({ actor: owner, id: dm, body: { trigger: 'submit-message', message: { id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: '@CI Fixer try it' }] } } })
  await chat.flush(startedIn!)
  const count = (await replyRows(dm)).length
  const failed = (await threadService.messages(dm)).at(-1)!
  replies.set('ag_hndcifix', () => 'Second try.')
  const again = await threadService.chat({ actor: owner, id: dm, body: { trigger: 'regenerate-message', messageId: failed.id } })
  assert.equal(again.startedIn, startedIn)
  await chat.flush(again.startedIn!)
  assert.deepEqual([(await replyRows(dm)).length, (await replyRows(dm)).at(-1)], [count, ['ag_hndcifix', 'Second try.']])
  replies.clear()
})

test('a saved chat keeps its copied answer: it can\'t be retried from there', async () => {
  const dm = 'ag_hndsaved'
  await db.insertInto('agent').values({ id: dm, name: 'Saver', owner_id: OWNER.id, instructions: '#', model: 'sonnet', net: 97, channel_key: seal('s'.repeat(48)), awake: true, shared: true }).execute()
  await chat.flush(await tag({ dm, text: '@CI Fixer try it' }))
  const copy = (await threadService.messages(dm)).at(-1)!
  const { id } = await threadService.settleMain({ actor: OWNER, id: dm, lastMessageId: copy.id })
  const kept = await replyRows(id)
  await assert.rejects(threadService.chat({ actor: OWNER, id, body: { trigger: 'regenerate-message', messageId: copy.id } }), /can’t be retried/)
  assert.deepEqual([await replyRows(id), await replyRows(dm)], [kept, []])
})

test('an answer that lands after the person looked still shows the chat as new', async () => {
  const dm = 'ag_hndchief'
  replies.set('ag_hndcifix', async () => {
    await threadService.seen({ actor: OWNER, id: dm })
    await new Promise((resolve) => setTimeout(resolve, 5))
    return 'Fixed.'
  })
  await chat.flush(await tag({ dm, text: '@CI Fixer fix it' }))
  const { status, seenAt, updatedAt } = await threadService.view({ actor: OWNER, id: dm })
  assert.equal(status, 'done')
  assert.ok(updatedAt > seenAt!)
  replies.clear()
})

test('a full answer that also tags another bot reaches the DM, and so does the other bot\'s', async () => {
  replies.set('ag_hndcifix', () => 'The deploy failed on 0042.\n\n@DB Keeper can you roll it back?')
  replies.set('ag_hnddbkpr', () => 'Rolled back.')
  const id = await tag({ dm: 'ag_hndchief', text: '@CI Fixer why did the deploy fail?' })
  await chat.flush(id)
  assert.deepEqual(await toldIn('ag_hndchief', id), ['The deploy failed on 0042.\n\n@DB Keeper can you roll it back?', 'Rolled back.'])
  replies.clear()
})

test('the lead knows a tagged bot\'s answer that landed after its own later reply', async () => {
  const dm = 'ag_hndchief'
  replies.set('ag_hndcifix', async () => {
    await inbox.receive({ botId: dm, where: dm, said: [said('between', 'and what time is it?')] })
    return 'Pin the clock to UTC.'
  })
  replies.set(dm, () => 'Noon.')
  await chat.flush(await tag({ dm, text: '@CI Fixer how do we fix the clock?' }))
  calls.length = 0
  await inbox.receive({ botId: dm, where: dm, said: [said('after', 'do what CI Fixer said')] })
  assert.match(calls[0]!.asked, /CI Fixer: Pin the clock to UTC\./)
  calls.length = 0
  await inbox.receive({ botId: dm, where: dm, said: [said('later', 'thanks')] })
  assert.doesNotMatch(calls[0]!.asked, /Pin the clock/, 'and is told once')
  replies.clear()
})

test('the lead knows an old question the update copied into its chat after its own last reply', async () => {
  const dm = 'ag_hndchief'
  const at = new Date(Date.now() - 60 * 60_000)
  const id = threadService.inboundId({ threadId: dm, at, ref: 'copied' }) + '-main'
  const copied = { id, role: 'assistant', parts: [{ type: 'text', text: 'Which week do you mean?' }], metadata: { mainWork: 'th_old', taskId: 'th_old', mainAnswers: [], wake: true, landed: Date.now() } }
  await db.insertInto('message').values({ id, thread_id: dm, created_at: at, body: JSON.stringify(copied) }).execute()
  threadService.reread()
  calls.length = 0
  await inbox.receive({ botId: dm, where: dm, said: [said('week', 'the last one of November')] })
  assert.match(calls[0]!.asked, /Which week do you mean\?/)
  replies.clear()
})

test('a tagged bot with nothing to say still ends in words, unless another bot answered', async () => {
  replies.set('ag_hndcifix', () => 'NO_REPLY')
  const quiet = await tag({ dm: 'ag_hndchief', text: '@CI Fixer main is green, fyi' })
  await chat.flush(quiet)
  await threadService.tellMain(quiet)
  assert.deepEqual(await toldIn('ag_hndchief', quiet), ['Nothing to add.'])
  replies.set('ag_hnddbkpr', () => 'Noted.')
  const both = await tag({ dm: 'ag_hndchief', text: '@CI Fixer @DB Keeper main is green, fyi' })
  await chat.flush(both)
  assert.deepEqual(await toldIn('ag_hndchief', both), ['Noted.'])
  replies.clear()
})

test('two devices that open a thread on one message at once get the same thread, and no bot answers it', async () => {
  const root = threadService.newMessageId()
  await threadService.add({ threadId: 'ag_hndchief', messages: [{ id: root, role: 'user', parts: [{ type: 'text', text: 'plan the launch' }], metadata: { author: 'mo@example.com', overheard: true, to: [] } }] })
  calls.length = 0
  const ids = await Promise.all([1, 2].map(() => threadService.startOn({ botId: 'ag_hndchief', messageId: root, to: [] })))
  await chat.flush(ids[0]!)
  assert.equal(ids[0], ids[1])
  assert.deepEqual([(await threadService.messages(ids[0]!)).length, calls.length], [1, 0])
})

test('two bots tagged in one message each get their own turn, and only for what is addressed to them', async () => {
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ botId: 'ag_hndcifix', where: id, said: [said('m1', '@CI Fixer and @DB Keeper look', { to: ['ag_hndcifix', 'ag_hnddbkpr'] })] })
  assert.deepEqual(calls.map((call) => call.agentId).sort(), ['ag_hndcifix', 'ag_hnddbkpr'])
  calls.length = 0
  await chat.flush(id)
  assert.equal(calls.length, 0, 'nothing is answered twice')
})

test('bots that keep tagging each other stop at 3 hops with one note', async () => {
  replies.set('ag_hndchief', () => '@CI Fixer yours.')
  replies.set('ag_hndcifix', () => '@DB Keeper yours.')
  replies.set('ag_hnddbkpr', () => '@CI Fixer back to you.')
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ botId: 'ag_hndchief', where: id, said: [said('p1', 'go')] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief', 'ag_hndcifix', 'ag_hnddbkpr'])
  const said2 = await threadService.messages(id)
  const notes = said2.filter((each) => (each.message.metadata as { notice?: boolean }).notice)
  assert.deepEqual(notes.map((each) => String(each.message.parts[0]?.text)), [STOPPED_HOPS])
  assert.deepEqual(said2.map((each) => (each.message.metadata as { hops?: number }).hops ?? null).filter((hops) => hops !== null), [1, 2, 3])
  await chat.flush(id)
  assert.equal((await threadService.messages(id)).filter((each) => (each.message.metadata as { notice?: boolean }).notice).length, 1, 'the note is written once')
  assert.deepEqual(await toldIn('ag_hndchief', id), [`@CI Fixer back to you.\n\n${STOPPED_HOPS}`], 'the DM says once why the bots stopped')
  replies.clear()
})

test('after the hop limit stops a chain, no bot turn starts from it and the note is written once, even with two branches in flight', async () => {
  const id = await webThread()
  const at = Date.now() - 10_000
  const msg = (n: number, ref: string) => threadService.inboundId({ threadId: id, at: new Date(at + n * 1000), ref })
  const asked = msg(0, 'q0')
  const chief = msg(1, 'r1')
  const fixer = msg(2, 'r2')
  const keeper = msg(3, 'r3')
  const reply = (text: string, metadata: Record<string, unknown>) => ({ role: 'assistant' as const, parts: [{ type: 'text', text }], metadata })
  await threadService.add({ threadId: id, messages: [
    { id: asked, role: 'user', parts: [{ type: 'text', text: 'any 5xx spikes?' }], metadata: { author: 'mo@example.com' } },
    { id: chief, ...reply('@CI Fixer @DB Keeper both of you', { answered: asked, hops: 1, by: 'mo@example.com', handoff: 'done', to: ['ag_hndcifix', 'ag_hnddbkpr'] }) },
    { id: fixer, ...reply('@DB Keeper did it deploy?', { agentId: 'ag_hndcifix', answered: chief, hops: 2, by: 'mo@example.com', handoff: 'done', to: ['ag_hnddbkpr'] }) },
    { id: keeper, ...reply('@CI Fixer no deploy.', { agentId: 'ag_hnddbkpr', answered: chief, hops: 3, by: 'mo@example.com', handoff: 'pending' }) },
  ] })
  replies.set('ag_hnddbkpr', () => '@CI Fixer agreed, closing.')
  replies.set('ag_hndcifix', () => '@DB Keeper ok.')
  calls.length = 0
  await chat.sweep()
  await chat.sweep()
  const notes = (await threadService.messages(id)).filter((each) => (each.message.metadata as { stop?: boolean }).stop)
  assert.equal(notes.length, 1, 'one note for the chain')
  assert.deepEqual(calls.filter((call) => call.session.startsWith(id)), [], 'DB Keeper\'s hop-2 message from before the stop starts no turn')
  const late = threadService.newMessageId()
  await threadService.add({ threadId: id, messages: [{ id: late, ...reply('@CI Fixer one more thing', { agentId: 'ag_hnddbkpr', answered: fixer, hops: 3, by: 'mo@example.com', handoff: 'pending' }) }] })
  await chat.sweep()
  assert.equal((await threadService.messages(id)).filter((each) => (each.message.metadata as { stop?: boolean }).stop).length, 1, 'a reply that was in flight adds no second note')
  assert.deepEqual(calls.filter((call) => call.session.startsWith(id)), [], 'and wakes nobody')
  calls.length = 0
  replies.set('ag_hndcifix', () => 'Done.')
  await inbox.receive({ botId: 'ag_hndcifix', where: id, said: [said('q9', '@CI Fixer keep going', { to: ['ag_hndcifix'] })] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndcifix'], 'a person\'s tag starts a fresh chain, and the old bot messages stay answered')
  replies.clear()
})

test('a tagged bot the person can\'t use is not woken, and the thread says so', async () => {
  await db.insertInto('agent').values({ id: 'ag_hndprivt', name: 'Private', owner_id: 'usr_hndownr', instructions: '#', model: 'sonnet', net: 99, channel_key: seal('p'.repeat(48)), awake: true, shared: false }).execute()
  replies.set('ag_hndchief', () => '@Private take this.')
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ botId: 'ag_hndchief', where: id, said: [{ ...said('a1', 'help'), author: 'bo@example.com' }] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'])
  assert.deepEqual((await replyRows(id)).at(-1), ['lead', unreachedNote(['Private'])])
  await db.deleteFrom('agent').where('id', '=', 'ag_hndprivt').execute()
  replies.clear()
})

test('discord: a shared bot that isn\'t in the channel still gets the hand-off, and its answer goes out through the lead\'s bot', async () => {
  const sent = mock.method(channelService, 'send', async ({ botId }: Parameters<typeof channelService.send>[0]) => ({ url: '', messageId: `d${Math.random()}${botId}` }))
  replies.set('ag_hndchief', () => '@DB Keeper how many configs?')
  replies.set('ag_hnddbkpr', () => '25 configs.')
  const id = await threadService.placeThread({ botId: 'ag_hndchief', place: { platform: 'discord', chat_id: '777', thread_id: '778', chat_name: '' } })
  calls.length = 0
  await inbox.receive({ botId: 'ag_hndchief', where: id, said: [{ ...said('dc1', 'what did they pull?'), author: 'Mo' }] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief', 'ag_hnddbkpr'])
  assert.deepEqual(sent.mock.calls.map((call) => [call.arguments[0]?.botId, call.arguments[0]?.text, call.arguments[0]?.via]), [['ag_hndchief', '@DB Keeper how many configs?', undefined], ['ag_hnddbkpr', '25 configs.', 'ag_hndchief']], 'the helper posts as itself, through the lead\'s bot')
  sent.mock.restore()
  replies.clear()
})

test('discord: a private bot outside the channel is not woken, and the channel is told', async () => {
  await db.insertInto('agent').values({ id: 'ag_hndprivd', name: 'Hidden', owner_id: 'usr_hndownr', instructions: '#', model: 'sonnet', net: 98, channel_key: seal('h'.repeat(48)), awake: true, shared: false }).execute()
  const sent = mock.method(channelService, 'send', async ({ botId }: Parameters<typeof channelService.send>[0]) => ({ url: '', messageId: `d${Math.random()}${botId}` }))
  replies.set('ag_hndchief', () => '@Hidden take this.')
  const id = await threadService.placeThread({ botId: 'ag_hndchief', place: { platform: 'discord', chat_id: '779', thread_id: '780', chat_name: '' } })
  calls.length = 0
  await inbox.receive({ botId: 'ag_hndchief', where: id, said: [{ ...said('dc2', 'help'), author: 'Mo' }] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'])
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]?.text), ['@Hidden take this.', unreachedNote(['Hidden'])])
  sent.mock.restore()
  await db.deleteFrom('agent').where('id', '=', 'ag_hndprivd').execute()
  replies.clear()
})

test('kill points: a crash anywhere heals on the next sweep, with nothing lost and nothing twice', async (t) => {
  await t.test('after a message is received, before its turn', async () => {
    const id = await webThread()
    await threadService.add({ threadId: id, messages: [{ id: threadService.inboundId({ threadId: id, at: new Date(), ref: 'k1' }), role: 'user', parts: [{ type: 'text', text: 'lost?' }], metadata: { author: 'mo@example.com' } }] })
    calls.length = 0
    await chat.sweep()
    await chat.sweep()
    assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'])
    assert.equal((await replyRows(id)).length, 1)
  })

  await t.test('mid-turn with no tool called: run again once', async () => {
    const id = await webThread()
    await threadService.add({ threadId: id, messages: [{ id: threadService.inboundId({ threadId: id, at: new Date(), ref: 'k2' }), role: 'user', parts: [{ type: 'text', text: 'half way' }], metadata: { author: 'mo@example.com' } }] })
    await db.insertInto('turn').values({ id: 'msg_turnk2xx', thread_id: id, agent_id: 'ag_hndchief' }).execute()
    await db.insertInto('turn_chunk').values([{ turn_id: 'msg_turnk2xx', seq: 0, chunk: JSON.stringify({ type: 'start' }) }, { turn_id: 'msg_turnk2xx', seq: 1, chunk: JSON.stringify({ type: 'message-metadata', messageMetadata: { run: 'chatcmpl-cutoff' } }) }]).execute()
    await threadService.recover()
    assert.equal((await replyRows(id)).length, 0, 'no note: it runs again')
    calls.length = 0
    await chat.sweep()
    assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'])
  })

  await t.test('mid-turn after a tool call: the reply so far is saved and the bot is told to carry on', async () => {
    const id = await webThread()
    await threadService.add({ threadId: id, messages: [{ id: threadService.inboundId({ threadId: id, at: new Date(), ref: 'k3' }), role: 'user', parts: [{ type: 'text', text: 'open a PR' }], metadata: { author: 'mo@example.com' } }] })
    await db.insertInto('turn').values({ id: 'msg_turnk3xx', thread_id: id, agent_id: 'ag_hndchief' }).execute()
    const work = { type: 'data-work', id: 'work', data: { calls: [{ id: 'c', tool: 'web_search', app: null, kind: 'read', label: 'Search the web', past: 'Searched the web', ms: 1, status: 'done' }], ms: 1 } }
    await db.insertInto('turn_chunk').values([{ turn_id: 'msg_turnk3xx', seq: 0, chunk: JSON.stringify({ type: 'start' }) }, { turn_id: 'msg_turnk3xx', seq: 1, chunk: JSON.stringify(work) }]).execute()
    calls.length = 0
    await threadService.recover()
    assert.equal((await replyRows(id)).filter(([, text]) => text.startsWith('Stopped')).length, 0, 'no Stopped note')
    const said = await threadService.messages(id)
    assert.ok(said.some((each) => (each.message.metadata as { resumed?: boolean } | undefined)?.resumed), 'a silent continue wake is saved')
    assert.equal((said.find((each) => each.message.id === 'msg_turnk3xx')?.message.metadata as { carriesOn?: boolean } | undefined)?.carriesOn, true, 'the cut reply says another follows')
    assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'], 'the bot runs again at once')
  })

  await t.test('cut off again while resuming: a note, not a loop', async () => {
    const id = await webThread()
    await threadService.add({ threadId: id, messages: [{ id: threadService.inboundId({ threadId: id, at: new Date(), ref: 'k3b' }), role: 'user', parts: [{ type: 'text', text: 'carry on' }], metadata: { author: 'OpenHut', resumed: true } }] })
    await db.insertInto('turn').values({ id: 'msg_turnk3yy', thread_id: id, agent_id: 'ag_hndchief' }).execute()
    const work = { type: 'data-work', id: 'work', data: { calls: [{ id: 'c', tool: 'web_search', app: null, kind: 'read', label: 'Search the web', past: 'Searched the web', ms: 1, status: 'done' }], ms: 1 } }
    await db.insertInto('turn_chunk').values([{ turn_id: 'msg_turnk3yy', seq: 0, chunk: JSON.stringify({ type: 'start' }) }, { turn_id: 'msg_turnk3yy', seq: 1, chunk: JSON.stringify(work) }]).execute()
    await threadService.recover()
    const [[, note]] = await replyRows(id)
    assert.match(note, /^OpenHut restarted before Planner finished\. Ask again\. It had already run: Searched the web\.$/)
    assert.equal((await toldIn('ag_hndchief', id)).at(-1), note, 'the DM hears it too')
    calls.length = 0
    await chat.sweep()
    assert.equal(calls.length, 0)
  })

  await t.test('after a Discord reply that tags someone is saved, before it is posted', async () => {
    const place = { platform: 'discord', chat_id: '555', thread_id: '556', chat_name: '' }
    await db.insertInto('channel').values({ id: 'ch_hnddisco', agent_id: 'ag_hndcifix', kind: 'discord', status: 'connected', account: null, owner_address: '', open: false, allowed: '555', secrets: '' }).execute()
    const sent = mock.method(channelService, 'send', async ({ botId }: { botId: string }) => ({ url: '', messageId: `d${botId}` }))
    const id = await threadService.placeThread({ botId: 'ag_hndchief', place })
    const asked = threadService.inboundId({ threadId: id, at: new Date(Date.now() - 1000), ref: '900' })
    await threadService.add({ threadId: id, messages: [
      { id: asked, role: 'user', parts: [{ type: 'text', text: 'fix it' }], metadata: { author: 'Mo', to: ['ag_hndchief'] } },
      { id: threadService.newMessageId(), role: 'assistant', parts: [{ type: 'text', text: '@CI Fixer this one.' }], metadata: { answered: asked, hops: 1, delivery: 'pending', handoff: 'pending' } },
    ] })
    assert.deepEqual((await threadService.outstanding(id)).handoff, [], 'no hand-off before the post lands')
    calls.length = 0
    await chat.sweep()
    await chat.sweep()
    assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]?.botId), ['ag_hndchief', 'ag_hndcifix'], 'each reply posted once, through its author\'s bot')
    assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndcifix'], 'handed off once, after the post')
    sent.mock.restore()
  })

  await t.test('after a reply that tags someone is saved, before the hand-off', async () => {
    const id = await webThread()
    const asked = threadService.inboundId({ threadId: id, at: new Date(Date.now() - 1000), ref: 'k5' })
    await threadService.add({ threadId: id, messages: [
      { id: asked, role: 'user', parts: [{ type: 'text', text: 'who?' }], metadata: { author: 'mo@example.com' } },
      { id: threadService.newMessageId(), role: 'assistant', parts: [{ type: 'text', text: '@DB Keeper yours.' }], metadata: { answered: asked, hops: 1, by: 'mo@example.com', handoff: 'pending' } },
    ] })
    calls.length = 0
    await chat.sweep()
    await chat.sweep()
    assert.deepEqual(calls.map((call) => call.agentId), ['ag_hnddbkpr'])
  })
})

test('delegate from a DM opens the thread on the message being answered, and a coder runs inside it', async () => {
  const { delegate } = await import('../../../src/plugins/delegate/index.ts')
  const { delegations } = await import('../../../src/plugins/delegations/service.ts')
  await db.updateTable('agent').set({ coders: ['codex'] }).where('id', '=', 'ag_hndchief').execute()
  const bot = { id: 'ag_hndchief', owner_id: 'usr_hndownr', net: 1 }
  const dm = { platform: 'api_server', chat_id: 'ag_hndchief' }
  const parents: string[] = []
  const run = mock.method(delegations, 'run', async ({ parentId }: { parentId: string }) => { parents.push(parentId); return 'It\'s working.' })
  const root = threadService.newMessageId()
  await threadService.add({ threadId: 'ag_hndchief', messages: [{ id: root, role: 'user', parts: [{ type: 'text', text: 'prepare a launch checklist' }], metadata: { author: 'mo@example.com', to: ['ag_hndchief'] } }] })
  const turnOf = mock.method(threadService, 'turnOf', async () => ({ threadId: 'ag_hndchief', askedId: root, by: 'mo@example.com', personId: 'usr_hndownr' }))
  replies.set('ag_hndchief', () => 'Working on it here.')
  calls.length = 0
  assert.match(String(await delegate.tools.delegate.run({ to: 'DB Keeper', brief: 'x', title: 'x' }, { bot, origin: dm })), /Tag @DB Keeper in your reply/)
  const said = String(await delegate.tools.delegate.run({ to: 'thread', brief: 'Write the checklist.', title: 'Launch checklist' }, { bot, origin: dm }))
  const id = /th_\w+/.exec(said)?.[0] ?? ''
  assert.equal((await threadService.view({ actor: { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' }, id })).root, root)
  const seen = await threadService.view({ actor: { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' }, id })
  assert.equal(seen.replies, 0)
  assert.deepEqual(await replyRows(id), [])
  assert.deepEqual(calls, [], 'a task anchor never starts another bot turn')
  assert.match(String(await delegate.tools.delegate.run({ to: 'thread', brief: 'x', title: 'x' }, { bot, origin: { ...dm, chat_id: `${id}.s1` } })), /already in a thread/)
  const code = { to: 'codex', brief: 'Fix it.', title: 'Fix it', cwd: '~/app' }
  await delegate.tools.delegate.run(code, { bot, origin: dm })
  await delegate.tools.delegate.run(code, { bot, origin: { ...dm, chat_id: `${id}.s1` } })
  assert.deepEqual(parents, [id, id])
  run.mock.restore()
  turnOf.mock.restore()
  replies.clear()
})

test('reading long history is bounded, hides internal wakes and does not start a turn', async () => {
  const id = await webThread()
  const before = calls.length
  const messages = Array.from({ length: 38 }, (_, n) => ({
    id: threadService.newMessageId(), role: 'assistant' as const, parts: [{ type: 'text', text: 'Line ' + n }], metadata: { silent: n === 36 },
  }))
  await threadService.add({ threadId: id, messages })
  await threadService.add({ threadId: id, messages: [{ id: threadService.newMessageId(), role: 'user', parts: [{ type: 'text', text: 'Worker event' }], metadata: { wake: true } }] })
  const last = await threadService.history(id)
  assert.deepEqual(last.entries.map(item => item.text), ['Line 35', 'Line 37'])
  assert.ok(last.before)
  const older = await threadService.history(id, last.before)
  assert.equal(older.entries.length, 30)
  assert.equal(older.entries.at(-1)?.text, 'Line 34')
  assert.equal(calls.length, before)
})

test('a private correction can target only an open task of the selected bot', async () => {
  const actor = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
  const id = await webThread()
  const send = (taskId: string) => threadService.chat({ actor, id: 'ag_hndchief', body: {
    trigger: 'submit-message', message: { id: 'client-followup', role: 'user', parts: [{ type: 'text', text: 'Check Android too.' }], metadata: { taskId } },
  } })
  assert.equal((await send(id)).said?.meta.taskId, id)
  await assert.rejects(send(await webThread('ag_hndcifix')), /isn't in the chat anymore/)
  await assert.rejects(send('ag_hndchief'), /isn't in the chat anymore/)
})

test('Slack review keeps the private draft local, binds the destination and claims it once', async t => {
  const { draftFor, publishReply } = await import('../../../src/plugins/channels/thread-reply.ts')
  const { slack } = await import('../../../src/server/integrations/slack/slack.ts')
  const agent = 'ag_hndchief'
  const actor = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
  const channel = 'C0FINANCE1'
  await db.insertInto('channel').values({ id: 'ch_hndslack', agent_id: agent, kind: 'slack', status: 'connected', account: null, owner_address: '', open: false, allowed: channel, secrets: seal(JSON.stringify({ botToken: 'test', signingSecret: 'test' })) }).execute()
  const id = await threadService.placeThread({ botId: agent, place: { platform: 'slack', chat_id: channel, thread_id: '123.4', chat_name: '#support' } })
  const draft = threadService.newMessageId()
  await threadService.add({ threadId: agent, messages: [{ id: draft, role: 'assistant', parts: [{ type: 'text', text: 'Draft' }], metadata: { personId: actor.id, taskId: id, privateDraft: true } }] })
  const post = t.mock.method(slack, 'post', async (_input: Parameters<typeof slack.post>[0]) => ({ url: '', messageId: '123.8' }))
  assert.equal((await draftFor(id, actor))?.id, draft)
  assert.equal(await draftFor(id, { ...actor, id: 'usr_hndmembr', role: 'member' }), undefined)
  const request = { draft, text: 'Edited reply', root: '123.4', channel }
  await assert.rejects(publishReply(id, actor, { ...request, root: '999.9' }), /destination changed/)
  assert.equal(post.mock.callCount(), 0)
  const results = await Promise.allSettled([publishReply(id, actor, request), publishReply(id, actor, request)])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(post.mock.callCount(), 1)
  assert.equal(post.mock.calls[0]!.arguments[0].text, request.text)
  assert.equal(post.mock.calls[0]!.arguments[0].threadTs, request.root)
  assert.equal(await draftFor(id, actor), undefined)
})
