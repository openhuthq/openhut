import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { chat, STOPPED_HOPS, unreachedNote } from '../../../src/plugins/chat/flush.ts'
import { channelService } from '../../../src/plugins/channels/channel-service.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { taggedIn, threadService } from '../../../src/server/threads/thread-service.ts'
import { seed } from '../../../src/server/agents/seed.ts'
import { fakeAgentd } from '../../server/agents/signed-in.ts'
import { addPeople } from '../../server/people.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'

fakeAgentd()
await migrate()
await addPeople([{ id: 'usr_hndownr', email: 'mo@example.com', role: 'owner', removed_at: null }, { id: 'usr_hndmembr', email: 'bo@example.com', role: 'member', removed_at: null }])
const agents = [['ag_hndchief', 'Egghead', 'a'], ['ag_hndcifix', 'CI Fixer', 'b'], ['ag_hnddbkpr', 'DB Keeper', 'c']] as const
for (const [id, name, key] of agents) await db.insertInto('agent').values({ id, name, owner_id: 'usr_hndownr', instructions: '#', model: 'sonnet', net: 60 + key.charCodeAt(0), channel_key: seal(key.repeat(48)), awake: true, shared: true }).execute()

const replies = new Map<string, (asked: string) => string>()
const calls: { agentId: string; session: string; asked: string }[] = []
fakeLoop(({ agentId, session, text: asked }) => {
  if (session.endsWith('.title')) return 'Named thread'
  calls.push({ agentId, session, asked })
  return replies.get(agentId)?.(asked) ?? `${agentId} done.`
})

const said = (ref: string, text: string, meta: Record<string, unknown> = {}) => ({ ref, at: new Date(), author: 'mo@example.com', text, meta })
const replyRows = async (threadId: string) => (await threadService.messages(threadId)).filter((each) => each.message.role === 'assistant').map((each) => [(each.message.metadata as { agentId?: string }).agentId ?? 'lead', (each.message.parts.find((part) => part.type === 'text') as { text?: string } | undefined)?.text ?? ''])
const webThread = (lead = 'ag_hndchief') => threadService.open({ agentId: lead, title: 'New', origin: { platform: 'app', label: 'OpenHut' } })

test('a tag finds agents by name, longest name first, only as a whole word', () => {
  const names = new Map([['a', 'CI'], ['b', 'CI Fixer'], ['c', 'Egg']])
  assert.deepEqual(taggedIn({ text: 'That is @CI Fixer\'s job, not @Eggs or @egg.', names }), ['b', 'c'])
  assert.deepEqual(taggedIn({ text: 'mail ci@example.com', names }), [])
  assert.deepEqual(taggedIn({ text: 'write to mo@CI Fixer or x@egg.dev', names }), [], 'an @ inside a word or an address is no tag')
})

test('web: the lead tags another agent, which answers in the same thread; the thread lists both, and an untagged message still goes to the lead', async () => {
  replies.set('ag_hndchief', () => 'That\'s CI Fixer\'s job. @CI Fixer main is red on migrations/0042, can you take it?')
  replies.set('ag_hndcifix', () => 'On it. Fix PR #17914 is up.')
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ agentId: 'ag_hndchief', where: id, said: [said('w1', 'can you fix the CI?')] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief', 'ag_hndcifix'])
  assert.equal(calls[1].session, id, 'each agent keeps its own Hermes session, named by the thread')
  assert.match(calls[1].asked, /Egghead wrote:\n.*@CI Fixer main is red/s)
  assert.deepEqual(await replyRows(id), [['lead', 'That\'s CI Fixer\'s job. @CI Fixer main is red on migrations/0042, can you take it?'], ['ag_hndcifix', 'On it. Fix PR #17914 is up.']])
  const thread = await threadService.get({ id })
  assert.deepEqual([thread.lead, thread.members], ['ag_hndchief', ['ag_hndchief', 'ag_hndcifix']])
  const reply = (await threadService.messages(id)).find((each) => each.message.role === 'assistant')?.message.metadata
  assert.deepEqual(reply, { answered: (reply as { answered?: string } | undefined)?.answered, hops: 1, by: 'mo@example.com', handoff: 'done', to: ['ag_hndcifix'], mentions: [{ id: 'ag_hndcifix', kind: 'agent', name: 'CI Fixer' }] })
  calls.length = 0
  replies.set('ag_hndchief', () => 'Thanks.')
  await inbox.receive({ agentId: 'ag_hndchief', where: id, said: [said('w2', 'great')] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'], 'the untagged message goes to the lead only')
  replies.clear()
})

test('a reply in an agent\'s main chat that tags another agent starts a thread with both instead of pulling it in, and the main chat notes the move', async () => {
  replies.set('ag_hnddbkpr', () => '@CI Fixer the migration is yours.')
  replies.set('ag_hndcifix', () => 'On it.')
  calls.length = 0
  await inbox.receive({ agentId: 'ag_hnddbkpr', where: 'ag_hnddbkpr', said: [said('mm1', 'why is migrations/0042 failing?')] })
  const main = await threadService.messages('ag_hnddbkpr')
  const note = main.at(-1)?.message
  const movedTo = String((note?.metadata as { moved?: string }).moved)
  assert.match(movedTo, /^th_/)
  assert.equal((note?.parts[0] as { text?: string }).text, 'Moved to Why is migrations/0042 failing')
  assert.equal((await threadService.get({ id: movedTo })).title, 'Named thread', 'a moved thread is named after the first reply in it, whoever wrote it')
  assert.deepEqual((await threadService.get({ id: 'ag_hnddbkpr' })).members, ['ag_hnddbkpr'])
  assert.deepEqual(await replyRows(movedTo), [['lead', '@CI Fixer the migration is yours.'], ['ag_hndcifix', 'On it.']])
  assert.deepEqual(calls.map((call) => [call.agentId, call.session]), [['ag_hnddbkpr', 'ag_hnddbkpr'], ['ag_hndcifix', movedTo]])
  assert.ok((await threadService.list({ actor: { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' }, mine: true })).some((each) => each.id === movedTo), 'the person behind it gets the new thread')
  await chat.sweep()
  assert.equal((await threadService.messages('ag_hnddbkpr')).filter((each) => (each.message.metadata as { moved?: string }).moved).length, 2, 'a sweep moves nothing twice: the reply and its note')
  replies.clear()
})

test('two agents tagged in one message each get their own turn, and only for what is addressed to them', async () => {
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ agentId: 'ag_hndcifix', where: id, said: [said('m1', '@CI Fixer and @DB Keeper look', { to: ['ag_hndcifix', 'ag_hnddbkpr'] })] })
  assert.deepEqual(calls.map((call) => call.agentId).sort(), ['ag_hndcifix', 'ag_hnddbkpr'])
  calls.length = 0
  await chat.flush(id)
  assert.equal(calls.length, 0, 'nothing is answered twice')
})

test('agents that keep tagging each other stop at 3 hops with one note', async () => {
  replies.set('ag_hndchief', () => '@CI Fixer yours.')
  replies.set('ag_hndcifix', () => '@DB Keeper yours.')
  replies.set('ag_hnddbkpr', () => '@CI Fixer back to you.')
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ agentId: 'ag_hndchief', where: id, said: [said('p1', 'go')] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief', 'ag_hndcifix', 'ag_hnddbkpr'])
  const said2 = await threadService.messages(id)
  const notes = said2.filter((each) => (each.message.metadata as { notice?: boolean }).notice)
  assert.deepEqual(notes.map((each) => String(each.message.parts[0]?.text)), [STOPPED_HOPS])
  assert.deepEqual(said2.map((each) => (each.message.metadata as { hops?: number }).hops ?? null).filter((hops) => hops !== null), [1, 2, 3])
  await chat.flush(id)
  assert.equal((await threadService.messages(id)).filter((each) => (each.message.metadata as { notice?: boolean }).notice).length, 1, 'the note is written once')
  replies.clear()
})

test('after the hop limit stops a chain, no agent turn starts from it and the note is written once, even with two branches in flight', async () => {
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
  await inbox.receive({ agentId: 'ag_hndcifix', where: id, said: [said('q9', '@CI Fixer keep going', { to: ['ag_hndcifix'] })] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndcifix'], 'a person\'s tag starts a fresh chain, and the old agent messages stay answered')
  replies.clear()
})

test('a tagged agent the person can\'t use is not woken, and the thread says so', async () => {
  await db.insertInto('agent').values({ id: 'ag_hndprivt', name: 'Private', owner_id: 'usr_hndownr', instructions: '#', model: 'sonnet', net: 99, channel_key: seal('p'.repeat(48)), awake: true, shared: false }).execute()
  replies.set('ag_hndchief', () => '@Private take this.')
  const id = await webThread()
  calls.length = 0
  await inbox.receive({ agentId: 'ag_hndchief', where: id, said: [{ ...said('a1', 'help'), author: 'bo@example.com' }] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'])
  assert.deepEqual((await replyRows(id)).at(-1), ['lead', unreachedNote(['Private'])])
  await db.deleteFrom('agent').where('id', '=', 'ag_hndprivt').execute()
  replies.clear()
})

test('discord: a shared agent that isn\'t in the channel still gets the hand-off, and its answer goes out through the lead\'s bot', async () => {
  const sent = mock.method(channelService, 'send', async ({ agentId }: Parameters<typeof channelService.send>[0]) => ({ url: '', messageId: `d${Math.random()}${agentId}` }))
  replies.set('ag_hndchief', () => '@DB Keeper how many configs?')
  replies.set('ag_hnddbkpr', () => '25 configs.')
  const id = await threadService.placeThread({ agentId: 'ag_hndchief', place: { platform: 'discord', chat_id: '777', thread_id: '778', chat_name: '' } })
  calls.length = 0
  await inbox.receive({ agentId: 'ag_hndchief', where: id, said: [{ ...said('dc1', 'what did they pull?'), author: 'Mo' }] })
  assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief', 'ag_hnddbkpr'])
  assert.deepEqual(sent.mock.calls.map((call) => [call.arguments[0]?.agentId, call.arguments[0]?.text, call.arguments[0]?.via]), [['ag_hndchief', '@DB Keeper how many configs?', undefined], ['ag_hnddbkpr', '25 configs.', 'ag_hndchief']], 'the helper posts as itself, through the lead\'s bot')
  sent.mock.restore()
  replies.clear()
})

test('discord: a private agent outside the channel is not woken, and the channel is told', async () => {
  await db.insertInto('agent').values({ id: 'ag_hndprivd', name: 'Hidden', owner_id: 'usr_hndownr', instructions: '#', model: 'sonnet', net: 98, channel_key: seal('h'.repeat(48)), awake: true, shared: false }).execute()
  const sent = mock.method(channelService, 'send', async ({ agentId }: Parameters<typeof channelService.send>[0]) => ({ url: '', messageId: `d${Math.random()}${agentId}` }))
  replies.set('ag_hndchief', () => '@Hidden take this.')
  const id = await threadService.placeThread({ agentId: 'ag_hndchief', place: { platform: 'discord', chat_id: '779', thread_id: '780', chat_name: '' } })
  calls.length = 0
  await inbox.receive({ agentId: 'ag_hndchief', where: id, said: [{ ...said('dc2', 'help'), author: 'Mo' }] })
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

  await t.test('mid-turn after a tool call: the reply so far is saved and the agent is told to carry on', async () => {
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
    assert.deepEqual(calls.map((call) => call.agentId), ['ag_hndchief'], 'the agent runs again at once')
  })

  await t.test('cut off again while resuming: a note, not a loop', async () => {
    const id = await webThread()
    await threadService.add({ threadId: id, messages: [{ id: threadService.inboundId({ threadId: id, at: new Date(), ref: 'k3b' }), role: 'user', parts: [{ type: 'text', text: 'carry on' }], metadata: { author: 'OpenHut', resumed: true } }] })
    await db.insertInto('turn').values({ id: 'msg_turnk3yy', thread_id: id, agent_id: 'ag_hndchief' }).execute()
    const work = { type: 'data-work', id: 'work', data: { calls: [{ id: 'c', tool: 'web_search', app: null, kind: 'read', label: 'Search the web', past: 'Searched the web', ms: 1, status: 'done' }], ms: 1 } }
    await db.insertInto('turn_chunk').values([{ turn_id: 'msg_turnk3yy', seq: 0, chunk: JSON.stringify({ type: 'start' }) }, { turn_id: 'msg_turnk3yy', seq: 1, chunk: JSON.stringify(work) }]).execute()
    await threadService.recover()
    const [[, note]] = await replyRows(id)
    assert.match(note, /^Stopped: OpenHut restarted before Egghead finished\. Ask again\. It had already run: Searched the web\.$/)
    calls.length = 0
    await chat.sweep()
    assert.equal(calls.length, 0)
  })

  await t.test('after a Discord reply that tags someone is saved, before it is posted', async () => {
    const place = { platform: 'discord', chat_id: '555', thread_id: '556', chat_name: '' }
    await db.insertInto('channel').values({ id: 'ch_hnddisco', agent_id: 'ag_hndcifix', kind: 'discord', status: 'connected', account: null, owner_address: '', open: false, allowed: '555', secrets: '' }).execute()
    const sent = mock.method(channelService, 'send', async ({ agentId }: { agentId: string }) => ({ url: '', messageId: `d${agentId}` }))
    const id = await threadService.placeThread({ agentId: 'ag_hndchief', place })
    const asked = threadService.inboundId({ threadId: id, at: new Date(Date.now() - 1000), ref: '900' })
    await threadService.add({ threadId: id, messages: [
      { id: asked, role: 'user', parts: [{ type: 'text', text: 'fix it' }], metadata: { author: 'Mo', to: ['ag_hndchief'] } },
      { id: threadService.newMessageId(), role: 'assistant', parts: [{ type: 'text', text: '@CI Fixer this one.' }], metadata: { answered: asked, hops: 1, delivery: 'pending', handoff: 'pending' } },
    ] })
    assert.deepEqual((await threadService.outstanding(id)).handoff, [], 'no hand-off before the post lands')
    calls.length = 0
    await chat.sweep()
    await chat.sweep()
    assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]?.agentId), ['ag_hndchief', 'ag_hndcifix'], 'each reply posted once, through its author\'s bot')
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

test('Hut is seeded once with its profile, and comes back if its record is removed', async () => {
  await seed.run()
  await seed.run()
  const value = await db.selectFrom('agent').select(['name', 'profile', 'featured', 'summary']).where('id', '=', EGGHEAD.id).executeTakeFirstOrThrow()
  assert.deepEqual([value.name, value.profile, value.featured, value.summary], ['Hut', 'egghead', true, EGGHEAD.summary])
  assert.equal((await db.selectFrom('agent').select('id').where('profile', '=', 'egghead').execute()).length, 1)
  await db.deleteFrom('agent').where('id', '=', EGGHEAD.id).execute()
  await seed.run()
  assert.equal((await db.selectFrom('agent').select('name').where('id', '=', EGGHEAD.id).executeTakeFirst())?.name, 'Hut')
})

test('Hut delegates work to another agent from its main chat: the helper works in its own thread, its reply comes back to Hut, and the thread shows on the strip until settled', async () => {
  const { delegate } = await import('../../../src/plugins/delegate/index.ts')
  const { delegations } = await import('../../../src/plugins/delegations/service.ts')
  await db.updateTable('agent').set({ profile: 'egghead' }).where('id', '=', 'ag_hndchief').execute()
  replies.set('ag_hnddbkpr', () => '25 configs.')
  replies.set('ag_hndchief', () => 'DB Keeper says 25.')
  type Agent = Parameters<typeof delegate.tools.delegate.run>[1]['agent']
  const hut = { id: 'ag_hndchief', profile: 'egghead' } as Agent
  const turnOf = mock.method(threadService, 'turnOf', async () => ({ threadId: 'ag_hndchief' }))
  assert.match(String(await delegate.tools.delegate.run({ to: 'DB Keeper', brief: 'x', title: 'x' }, { agent: { id: 'ag_hndchief', profile: null } as Agent, origin: {} })), /^Only Hut hands work to teammates/)
  assert.match(String(await delegate.tools.delegate.run({ to: 'DB Keeper', brief: 'How many configs did platform X save?', title: 'Platform X configs' }, { agent: hut, origin: {} })), /^Gave ".+" \(th_\w+\) to DB Keeper\..*Don't tag @DB Keeper/)
  turnOf.mock.restore()
  const back = (await threadService.messages('ag_hndchief')).find((each) => (each.message.metadata as { answer?: unknown }).answer)
  const answer = (back?.message.metadata as { answer: { agentId: string; threadId: string } }).answer
  assert.equal(answer.agentId, 'ag_hnddbkpr')
  assert.equal((answer as { question?: string }).question, 'How many configs did platform X save?', 'the main chat shows the brief without the note sent to the thread')
  assert.deepEqual(await replyRows(answer.threadId), [['lead', '25 configs.']])
  assert.equal((await replyRows('ag_hndchief')).at(-1)?.[1], 'DB Keeper says 25.')
  const owner = { id: 'usr_hndownr', email: 'mo@example.com', role: 'owner' as const }
  assert.equal((await delegations.list({ actor: owner, parentId: 'ag_hndchief' }))[0]?.state, 'done', 'reading the answer doesn\'t settle it: it stays until the work is really done')
  await db.insertInto('delegation').values({ thread_id: 'th_hndchild', parent_id: answer.threadId, lead_id: 'ag_hnddbkpr', coder: 'claude', status: 'working' }).execute()
  assert.deepEqual((await delegations.list({ actor: owner, parentId: 'ag_hndchief' })).map((each) => each.state), ['working'], 'its Claude Code run keeps it working')
  await db.updateTable('thread').set({ steps: JSON.stringify([{ text: 'Count configs', done: true }, { text: 'Check the dupes', done: false }]), progress_state: 'working' }).where('id', '=', answer.threadId).execute()
  assert.deepEqual((await delegations.list({ actor: owner, parentId: 'ag_hndchief' }))[0]?.steps, { done: 1, total: 2, now: 'Check the dupes' }, 'the tracker shows how far a thread is and what it does now')
  await db.updateTable('thread').set({ progress_state: null }).where('id', '=', answer.threadId).execute()
  replies.set('ag_hnddbkpr', () => 'Claude Code finished: 26 configs.')
  await inbox.receive({ agentId: 'ag_hnddbkpr', where: answer.threadId, said: [{ ref: 'coder:hnd:1', at: new Date(), author: 'Claude Code', text: 'The run finished.', meta: { wake: true } }] })
  const reports = (await threadService.messages('ag_hndchief')).filter((each) => (each.message.metadata as { answer?: unknown }).answer)
  assert.equal(reports.length, 2, 'a later reply in the thread, woken by a finished run, reports back too')
  assert.match(JSON.stringify(reports[1]!.message.parts), /26 configs/)
  assert.equal((await delegations.list({ actor: owner, parentId: 'ag_hndchief' }))[0]?.state, 'working', 'Hut read it while the run still worked, so it stays')
  await db.deleteFrom('delegation').where('thread_id', '=', 'th_hndchild').execute()
  await db.insertInto('ask').values({ id: 'ask_hndopen', agent_id: 'ag_hnddbkpr', kind: 'send_card', input: '{}', title: 'Which platform?', why: 'x', origin: JSON.stringify({ platform: 'api_server', chat_id: answer.threadId }) }).execute()
  replies.set('ag_hnddbkpr', () => 'Which platform do you mean?')
  await inbox.receive({ agentId: 'ag_hnddbkpr', where: answer.threadId, said: [{ ref: 'coder:hnd:2', at: new Date(), author: 'Claude Code', text: 'The run stopped.', meta: { wake: true } }] })
  assert.equal((await delegations.list({ actor: owner, parentId: 'ag_hndchief' }))[0]?.state, 'needs', 'it needs someone, so Hut reading it doesn\'t settle it')
  const { default: Fastify } = await import('fastify')
  const { validatorCompiler } = await import('fastify-type-provider-zod')
  const { answerErrors } = await import('../../../src/server/platform/http-error.ts')
  const { threadController } = await import('../../../src/server/threads/thread-controller.ts')
  const { delegationsPlugin } = await import('../../../src/plugins/delegations/index.ts')
  const app = Fastify()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  await app.register(threadController, { prefix: '/api/threads' })
  await app.register(delegationsPlugin.routes!()['/api/delegations']!, { prefix: '/api/delegations' })
  const headers = { authorization: 'Bearer test-key' }
  const tray = async () => ((await app.inject({ method: 'GET', url: '/api/delegations?parent=ag_hndchief', headers })).json().data as { id: string }[]).map((each) => each.id)
  const settle = (archived: boolean) => app.inject({ method: 'PATCH', url: `/api/threads/${answer.threadId}`, headers, payload: { archived } })
  assert.deepEqual(await tray(), [answer.threadId])
  assert.equal((await settle(true)).statusCode, 200)
  assert.deepEqual(await tray(), [], 'settling the thread anywhere settles it on the strip')
  await settle(false)
  assert.deepEqual(await tray(), [answer.threadId], 'and reopening it brings it back')
  await app.close()
  await db.deleteFrom('ask').where('id', '=', 'ask_hndopen').execute()
  await db.updateTable('agent').set({ profile: null }).where('id', '=', 'ag_hndchief').execute()
  replies.clear()
})

test('Hut never delegates to a private agent for someone it can\'t match, and delegates as the person when it can', async () => {
  const { teammate } = await import('../../../src/plugins/hut/ask.ts')
  await db.updateTable('agent').set({ shared: false }).where('id', '=', 'ag_hnddbkpr').execute()
  assert.match(String(await teammate({ from: 'ag_hndchief', name: 'DB Keeper' })), /^Don't delegate to DB Keeper/)
  assert.deepEqual(await teammate({ from: 'ag_hndchief', name: 'DB Keeper', asker: 'usr_hndownr' }), { id: 'ag_hnddbkpr', name: 'DB Keeper' })
  assert.match(String(await teammate({ from: 'ag_hndchief', name: 'Nobody' })), /^There's no agent named Nobody/)
  await db.updateTable('agent').set({ shared: true }).where('id', '=', 'ag_hnddbkpr').execute()
})

test('a delegation reports to the thread that started it, even while another thread of the same agent is mid-turn', async () => {
  const { delegate } = await import('../../../src/plugins/delegate/index.ts')
  type Agent = Parameters<typeof delegate.tools.delegate.run>[1]['agent']
  await addPeople({ id: 'usr_hndlanes', email: 'lanes@example.com', role: 'member', removed_at: null })
  await db.insertInto('agent').values({ id: 'ag_hndlanes', name: 'Lanes', owner_id: 'usr_hndlanes', instructions: '#', model: 'sonnet', net: 151, channel_key: seal('k'.repeat(48)) }).execute()
  const mine = await threadService.open({ agentId: 'ag_hndlanes', key: 'lane:mine', title: 'Mock the tray', origin: { platform: 'app', label: 'OpenHut' } })
  const turnOf = mock.method(threadService, 'turnOf', async () => ({ threadId: 'th_someotherthread' }))
  const said = String(await delegate.tools.delegate.run({ to: 'thread', brief: 'Check the shots.', title: 'Check the shots' }, { agent: { id: 'ag_hndlanes', profile: null } as Agent, origin: { platform: 'api_server', chat_id: `${mine}.s1` } }))
  turnOf.mock.restore()
  const child = /\((th_\w+)\)/.exec(said)?.[1]
  const row = await db.selectFrom('delegation').select('parent_id').where('thread_id', '=', child ?? '').executeTakeFirst()
  assert.equal(row?.parent_id, mine, 'the call\'s own thread, not whichever turn started last')
  const again = (fresh: boolean) => delegate.tools.delegate.run({ to: 'thread', brief: 'Implement the changes.', title: 'Check the shots', fresh }, { agent: { id: 'ag_hndlanes', profile: null } as Agent, origin: { platform: 'api_server', chat_id: `${mine}.s1` } })
  assert.match(String(await again(false)), /Sent to "Check the shots"/)
  assert.match(String(await again(true)), /Started/)
  assert.match(String(await again(false)), /Several threads/)
})
