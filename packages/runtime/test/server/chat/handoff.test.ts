import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { chat, STOPPED_HOPS, unreachedNote } from '../../../src/server/chat/index.ts'
import { channelService } from '../../../src/server/channels/channel-service.ts'
import { inbox } from '../../../src/server/inbox/inbox.ts'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { HttpError } from '../../../src/server/platform/http-error.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { HERE } from '../../../src/server/team/home.ts'
import { taggedIn, threadService } from '../../../src/server/threads/thread-service.ts'
import { seed } from '../../../src/server/agents/seed.ts'
import { agent as autonomous } from '../../../src/core/agent.ts'
import { fakeAgentd } from '../agents/signed-in.ts'
import { addPeople } from '../people.ts'

fakeAgentd()
await migrate()
await addPeople([{ id: 'usr_hndownr', email: 'mo@example.com', role: 'owner', removed_at: null }, { id: 'usr_hndmembr', email: 'bo@example.com', role: 'member', removed_at: null }])
const agents = [['ag_hndchief', 'Egghead', 'a'], ['ag_hndcifix', 'CI Fixer', 'b'], ['ag_hnddbkpr', 'DB Keeper', 'c']] as const
for (const [id, name, key] of agents) await db.insertInto('agent').values({ id, name, owner_id: 'usr_hndownr', instructions: '#', model: 'sonnet', net: 60 + key.charCodeAt(0), channel_key: seal(key.repeat(48)), awake: true, shared: true }).execute()
const byKey = new Map(agents.map(([id, , key]) => [`Bearer ${key.repeat(48)}`, id]))

const replies = new Map<string, (asked: string) => string>()
const calls: { agentId: string; session: string; asked: string }[] = []
const hermes = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', () => {
    const agentId = byKey.get(String(req.headers.authorization)) ?? '?'
    if (String(req.headers['x-hermes-session-id']).endsWith('.title')) return res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Named thread' } }] })}\n\ndata: [DONE]\n\n`)
    const asked = String((JSON.parse(raw || '{"messages":[]}') as { messages: { content: unknown }[] }).messages.at(-1)?.content)
    calls.push({ agentId, session: String(req.headers['x-hermes-session-id']), asked })
    const text = replies.get(agentId)?.(asked) ?? `${agentId} done.`
    res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\ndata: [DONE]\n\n`)
  })
})
await new Promise<void>((resolve) => hermes.listen(0, '127.0.0.1', resolve))
config.agentApi = `http://127.0.0.1:${(hermes.address() as AddressInfo).port}`
test.after(() => hermes.close())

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
    const stopped = mock.method(autonomous, 'stopRun', async () => {})
    await threadService.recover()
    assert.deepEqual(stopped.mock.calls.map((call) => [call.arguments[0]?.agent.id, call.arguments[0]?.run]), [['ag_hndchief', 'chatcmpl-cutoff']], 'the run the restart cut off is stopped, so the next turn is not queued behind it')
    stopped.mock.restore()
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

test('Hut asks another agent in the background: the helper answers in its own thread, and the answer comes back to Hut, which replies with a card', async () => {
  const { ask } = await import('../../../src/plugins/hut/ask.ts')
  await db.updateTable('agent').set({ profile: 'egghead' }).where('id', '=', 'ag_hndchief').execute()
  replies.set('ag_hnddbkpr', () => '25 configs.')
  replies.set('ag_hndchief', () => 'DB Keeper says 25.')
  const id = await webThread()
  const turnOf = mock.method(threadService, 'turnOf', () => ({ threadId: id }))
  await assert.rejects(ask({ from: 'ag_hndcifix', name: 'DB Keeper', question: 'how many?' }), /Only Hut/)
  assert.match(await ask({ from: 'ag_hndchief', name: 'DB Keeper', question: 'How many configs did platform X save?' }), /^Asked DB Keeper\./)
  turnOf.mock.restore()
  const back = (await threadService.messages(id)).find((each) => (each.message.metadata as { answer?: unknown }).answer)
  const answer = (back?.message.metadata as { answer: { agentId: string; threadId: string } }).answer
  assert.equal(answer.agentId, 'ag_hnddbkpr')
  assert.deepEqual(await replyRows(answer.threadId), [['lead', '25 configs.']])
  assert.deepEqual(await replyRows(id), [['lead', 'DB Keeper says 25.']])
  const card = (await threadService.messages(id)).at(-1)?.message.parts.find((part) => part.type === 'data-asked')
  assert.ok(card, 'the reply carries the asked card')
  await db.updateTable('agent').set({ profile: null }).where('id', '=', 'ag_hndchief').execute()
  replies.clear()
})

test('Hut never asks a private agent for someone it can\'t match, and asks as the person when it can', async () => {
  const { ask } = await import('../../../src/plugins/hut/ask.ts')
  await db.updateTable('agent').set({ profile: 'egghead' }).where('id', '=', 'ag_hndchief').execute()
  await db.updateTable('agent').set({ shared: false }).where('id', '=', 'ag_hnddbkpr').execute()
  const id = await webThread()
  const turnOf = mock.method(threadService, 'turnOf', () => ({ threadId: id }))
  assert.match(await ask({ from: 'ag_hndchief', name: 'DB Keeper', question: 'x' }), /^Don't ask DB Keeper/)
  turnOf.mock.mockImplementation(() => ({ threadId: id, asker: 'usr_hndownr' }))
  const received = mock.method(inbox, 'receive', async () => id)
  assert.match(await ask({ from: 'ag_hndchief', name: 'DB Keeper', question: 'x' }), /^Asked DB Keeper\./)
  received.mock.restore()
  turnOf.mock.restore()
  await db.updateTable('agent').set({ shared: true }).where('id', '=', 'ag_hnddbkpr').execute()
  await db.updateTable('agent').set({ profile: null }).where('id', '=', 'ag_hndchief').execute()
})
