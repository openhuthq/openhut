import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import Fastify from 'fastify'
import { validatorCompiler } from 'fastify-type-provider-zod'
import { chat, retryable } from '../../../src/server/chat/index.ts'
import { inbox } from '../../../src/server/inbox/inbox.ts'
import { channelService } from '../../../src/server/channels/channel-service.ts'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors, HttpError } from '../../../src/server/platform/http-error.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { HERE } from '../../../src/server/team/home.ts'
import { threadController } from '../../../src/server/threads/thread-controller.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { post } from '../../../src/plugins/post/index.ts'
import { useFakeRecords } from '../agents/records-fake.ts'

await migrate()
useFakeRecords({ by: HERE })
await db.insertInto('person').values({ id: 'usr_hubownr', email: 'hub@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values({ id: 'ag_hubagent', name: 'Hubby', owner_id: 'usr_hubownr', instructions: '#', model: 'sonnet', net: 41, channel_key: seal('k'.repeat(48)), wanted: 'running', workspace: 'ws_hub' }).execute()

const CARD_JSONL = [
  '{"op":"add","path":"/root","value":"card"}',
  '{"op":"add","path":"/elements/card","value":{"type":"Card","props":{"title":"Prod is up"},"children":["facts"]}}',
  '{"op":"add","path":"/elements/facts","value":{"type":"Fields","props":{},"children":["f1"]}}',
  '{"op":"add","path":"/elements/f1","value":{"type":"Field","props":{"label":"Errors","value":"0"}}}',
].join('\n')
const CARD = { root: 'card', elements: {
  card: { type: 'Card', props: { title: 'Prod is up' }, children: ['facts'] },
  facts: { type: 'Fields', props: {}, children: ['f1'] },
  f1: { type: 'Field', props: { label: 'Errors', value: '0' } },
} }

const asked: { session: string; content: string; saved: string[] }[] = []
const opened = () => { let resolve = () => {}; return { promise: new Promise<void>((done) => { resolve = done }), resolve: () => resolve() } }
let gate = opened()
const hermes = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', async () => {
    const session = String(req.headers['x-hermes-session-id'])
    const content = String((JSON.parse(raw) as { messages: { content: unknown }[] }).messages.at(-1)?.content)
    const thread = await db.selectFrom('chat_thread').select('id').where('id', '=', session.split('.')[0] ?? '').executeTakeFirst()
    asked.push({ session, content, saved: thread ? (await threadService.get({ id: thread.id })).messages.map((message) => message.role) : [] })
    if (content.includes('slow')) await gate.promise
    const reply = content.includes('nothing new') ? '[SILENT] No change since the last alert.' : content.includes('as a card') ? `Here it is.\n\n\`\`\`spec\n${CARD_JSONL}\n\`\`\`` : `ECHO: ${content.split('\n').at(-1)}`
    res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`)
  })
})
await new Promise<void>((resolve) => hermes.listen(0, '127.0.0.1', resolve))
config.agentApi = `http://127.0.0.1:${(hermes.address() as AddressInfo).port}`
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
await app.register(threadController, { prefix: '/api/threads' })
test.after(() => { hermes.close(); return app.close() })

const general = { platform: 'discord', chat_id: '100', chat_name: '' }
const said = (ref: string, text: string, at = new Date()) => ({ ref, at, author: 'Ana', text })
const metadataOf = async (threadId: string) => (await threadService.get({ id: threadId })).messages.map((message) => [message.role, (message.metadata ?? {}) as Record<string, unknown>] as const)

test('a Discord message is saved before the turn, the reply is saved before it is posted, and both stay in one thread per Discord thread', async () => {
  const sent = mock.method(channelService, 'send', async ({ place }: { place: { thread_id?: string } }) => {
    const id = await threadService.placeThread({ agentId: 'ag_hubagent', place: { ...general, thread_id: place.thread_id } })
    const last = (await metadataOf(id)).at(-1)
    assert.deepEqual([last?.[0], last?.[1].delivery], ['assistant', 'pending'], 'the reply is saved before it is posted')
    return { url: '', messageId: '901' }
  })
  const place = { ...general, thread_id: '200', url: 'https://discord.com/channels/1/200' }
  const id = await inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'is prod up?', said: [said('200', 'is prod up?')] })
  assert.equal(asked.at(-1)?.session, id, 'the Hermes session is the thread id')
  assert.deepEqual(asked.at(-1)?.saved, ['user'], 'the message was saved before Hermes was called')
  assert.match(String(asked.at(-1)?.content), /^\(You were asked in this thread\. Your answer is posted here, so don.t also post it in the channel the thread is in\.\)\n\nAna wrote:\nis prod up\?$/, 'a turn from a Discord thread is told to answer there')
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]), [{ agentId: 'ag_hubagent', place, text: 'ECHO: is prod up?' }])
  assert.deepEqual((await metadataOf(id)).map(([role, metadata]) => [role, metadata.delivery ?? null, metadata.ref]), [['user', null, '200'], ['assistant', 'sent', '901']])
  assert.equal(await inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'x', said: [said('201', 'thanks')] }), id, 'the same Discord thread is the same thread')
  assert.notEqual(await inbox.receive({ agentId: 'ag_hubagent', where: { ...general, thread_id: '300' }, title: 'y', said: [said('300', 'other')] }), id)
  const thread = await threadService.get({ id })
  assert.deepEqual([thread.title, thread.readOnly, thread.continueUrl], ['is prod up?', true, 'https://discord.com/channels/1/200'])
  const refused = await app.inject({ method: 'POST', url: `/api/threads/${id}/chat`, headers: { authorization: 'Bearer test-key' }, payload: { trigger: 'submit-message', message: { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'from the web' }] } } })
  assert.deepEqual([refused.statusCode, refused.json().error.message], [409, 'This thread is in Discord. Reply there.'])
  sent.mock.restore()
})

test('a replayed message is saved once, and a rerun turn with nothing unanswered calls nobody', async () => {
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: '902' }))
  const place = { ...general, thread_id: '400' }
  const at = new Date()
  const id = await inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'once', said: [said('400', 'once', at)] })
  const calls = asked.length
  await inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'once', said: [said('400', 'once', at)] })
  assert.equal((await threadService.answer({ threadId: id })).text, '')
  await chat.flush(id)
  assert.equal(asked.length, calls)
  assert.equal(sent.mock.callCount(), 1)
  assert.deepEqual((await metadataOf(id)).map(([role]) => role), ['user', 'assistant'])
  sent.mock.restore()
})

test('two messages that arrive before the turn runs get one answer, and a message sent during a turn is still unanswered after it', async () => {
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: '903' }))
  const id = await threadService.placeThread({ agentId: 'ag_hubagent', place: { ...general, thread_id: '500' } })
  const user = (ref: string, text: string, at: Date) => ({ id: threadService.inboundId({ threadId: id, at, ref }), role: 'user' as const, parts: [{ type: 'text', text }], metadata: { author: 'Ana' } })
  await threadService.add({ threadId: id, messages: [user('501', 'first', new Date(Date.now() - 2000)), user('502', 'second', new Date(Date.now() - 1000))] })
  const calls = asked.length
  await threadService.answer({ threadId: id })
  assert.equal(asked.length, calls + 1)
  assert.match(String(asked.at(-1)?.content), /first[\s\S]*second/)
  await threadService.add({ threadId: id, messages: [user('503', 'late', new Date(Date.now() - 500))] })
  await threadService.answer({ threadId: id })
  assert.equal(asked.length, calls + 2, 'a message older than the last reply but not answered by it still gets a turn')
  sent.mock.restore()
})

test('two bots mentioned in one Discord message share one thread and one message, and each answers through its own bot', async () => {
  await db.insertInto('agent').values({ id: 'ag_hubother', name: 'Other', owner_id: 'usr_hubownr', instructions: '#', model: 'sonnet', net: 42, channel_key: seal('k'.repeat(48)), wanted: 'running', workspace: 'ws_hub' }).execute()
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: '905' }))
  const place = { ...general, thread_id: '700' }
  const at = new Date()
  const tagged = { ...said('700', 'both of you', at), meta: { to: ['ag_hubagent', 'ag_hubother'] } }
  const ids = await Promise.all(['ag_hubagent', 'ag_hubother'].map((agentId) => inbox.receive({ agentId, where: place, title: 'both', said: [tagged] })))
  assert.equal(ids[0], ids[1], 'one thread')
  const stored = await metadataOf(ids[0])
  assert.deepEqual(stored.map(([role, metadata]) => [role, metadata.agentId ?? null]), [['user', null], ['assistant', null], ['assistant', 'ag_hubother']], 'one message, two replies')
  assert.deepEqual((await threadService.get({ id: ids[0] })).members.sort(), ['ag_hubagent', 'ag_hubother'])
  assert.deepEqual(sent.mock.calls.map(({ arguments: [sent] }) => [sent?.agentId, sent?.place.thread_id]).sort(), [['ag_hubagent', '700'], ['ag_hubother', '700']])
  sent.mock.restore()
})

test('a reply the platform keeps refusing stays saved, marked failed with the reason', async () => {
  const sent = mock.method(channelService, 'send', async () => { throw new HttpError(400, 'The bot can\'t post there.') })
  const place = { ...general, thread_id: '600' }
  await assert.rejects(inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'down', said: [said('600', 'hello?')] }), /can't post there/)
  const id = await threadService.placeThread({ agentId: 'ag_hubagent', place })
  assert.deepEqual((await metadataOf(id)).map(([role, metadata]) => [role, metadata.delivery ?? null, metadata.error ?? null]), [['user', null, null], ['assistant', 'failed', 'The bot can\'t post there.']])
  sent.mock.restore()
})

test('a reply into a channel or thread deleted in Discord is marked failed once, without an error', async () => {
  const sent = mock.method(channelService, 'send', async () => { throw new HttpError(410, 'That channel or thread was deleted in Discord.') })
  const place = { ...general, thread_id: '650' }
  await inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'gone', said: [said('650', 'hello?')] })
  const id = await threadService.placeThread({ agentId: 'ag_hubagent', place })
  assert.deepEqual((await metadataOf(id)).map(([role, metadata]) => [role, metadata.delivery ?? null, metadata.error ?? null]), [['user', null, null], ['assistant', 'failed', 'That channel or thread was deleted in Discord.']])
  assert.equal(sent.mock.callCount(), 1)
  sent.mock.restore()
})

test('post_message with an incident key starts a thread on its first post, later posts go in it, and resolved closes the key', async () => {
  const target = mock.method(channelService, 'postTargets', async () => [{ channel: 'ch_hubdisco', chat: '100', place: '#general', target: 'discord:100' }])
  let ref = 904
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: String(ref++) }))
  const run = (input: Record<string, unknown>) => post.tools?.post_message?.run({ place: '#general', ...input } as never, { agent: { id: 'ag_hubagent', owner_id: 'usr_hubownr' }, origin: {} } as never)
  assert.equal(await run({ message: 'Chat Evals red on main.', incident: 'Chat Evals on main' }), 'Posted in #general.')
  assert.equal(await run({ message: 'Fix PR #17941 is up.', incident: 'chat evals on main' }), 'Posted in #general, in the thread for chat evals on main.')
  assert.equal(await run({ message: 'Green again.', incident: 'Chat Evals on main', resolved: true }), 'Posted in #general, in the thread for Chat Evals on main.')
  assert.equal(await run({ message: 'Chat Evals red again.', incident: 'Chat Evals on main' }), 'Posted in #general.')
  assert.equal(await run({ message: 'Deploy done.' }), 'Posted in #general.')
  const top = { platform: 'discord', chat_id: '100', chat_name: '#general' }
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]), [
    { agentId: 'ag_hubagent', place: top, text: 'Chat Evals red on main.' },
    { agentId: 'ag_hubagent', place: { ...top, thread_id: '904' }, text: 'Fix PR #17941 is up.' },
    { agentId: 'ag_hubagent', place: { ...top, thread_id: '904' }, text: 'Green again.' },
    { agentId: 'ag_hubagent', place: top, text: 'Chat Evals red again.' },
    { agentId: 'ag_hubagent', place: top, text: 'Deploy done.' },
  ])
  target.mock.restore()
  sent.mock.restore()
})

test('a webhook run in a Discord thread that answers [SILENT] posts and saves nothing', async () => {
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: '950' }))
  const threadId = await threadService.placeThread({ agentId: 'ag_hubagent', place: { ...general, thread_id: '950' }, title: 'CPU high' })
  await inbox.receive({ agentId: 'ag_hubagent', where: threadId, said: [{ ...said('hd_950', 'CPU high again, nothing new'), meta: { wake: true } }] })
  await chat.flush(threadId)
  assert.deepEqual((await threadService.get({ id: threadId })).messages.map((message) => message.role), ['user'], 'the silent closing record is hidden')
  assert.deepEqual((await threadService.messages(threadId)).map((each) => [each.message.role, (each.message.metadata as { silent?: boolean }).silent ?? false]), [['user', false], ['assistant', true]])
  assert.equal(sent.mock.callCount(), 0)
  sent.mock.restore()
})

test('a mention that arrives while the agent is answering the thread joins that answer: one reply for both', async () => {
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: '960' }))
  gate = opened()
  const place = { ...general, thread_id: '960' }
  const first = inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'x', said: [said('960', 'own this slow CI run')] })
  while (!asked.some((each) => each.content.includes('own this slow CI run'))) await new Promise((resolve) => setTimeout(resolve, 20))
  const second = inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'x', said: [said('961', 'and tag me on the PR')] })
  await new Promise((resolve) => setTimeout(resolve, 100))
  gate.resolve()
  await Promise.all([first, second])
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]?.text), ['ECHO: and tag me on the PR'])
  assert.match(asked.at(-1)?.content ?? '', /own this slow CI run[\s\S]*and tag me on the PR/)
  sent.mock.restore()
})

test('a reply with a card in a Discord thread is posted with its card, not just its text', async () => {
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: '950' }))
  const place = { ...general, thread_id: '950', url: 'https://discord.com/channels/1/950' }
  await inbox.receive({ agentId: 'ag_hubagent', where: place, title: 'status', said: [said('950', 'show status as a card')] })
  const [call] = sent.mock.calls.map((each) => each.arguments[0] as { text: string; card?: unknown })
  assert.equal(call?.text.trim(), 'Here it is.')
  assert.deepEqual(call?.card, CARD)
  sent.mock.restore()
})

test('post_message posts a card in its message as a card, keeps incident threads on the first post, and refuses a broken card', async () => {
  const target = mock.method(channelService, 'postTargets', async () => [{ channel: 'ch_hubdisco', chat: '100', place: '#general', target: 'discord:100' }])
  let ref = 9700
  const sent = mock.method(channelService, 'send', async () => ({ url: '', messageId: String(ref++) }))
  const run = (input: Record<string, unknown>) => post.tools?.post_message?.run({ place: '#general', ...input } as never, { agent: { id: 'ag_hubagent', owner_id: 'usr_hubownr' }, origin: {} } as never)
  assert.equal(await run({ message: `Digest for today.\n\n\`\`\`spec\n${CARD_JSONL}\n\`\`\``, incident: 'Digest' }), 'Posted in #general.')
  assert.equal(await run({ message: `\`\`\`spec\n${CARD_JSONL}\n\`\`\``, incident: 'digest' }), 'Posted in #general, in the thread for digest.')
  assert.deepEqual(await run({ message: 'Oops\n```spec\n{"op":"add","path":"/root","value":"x"}\n```' }), { text: 'The card in message isn\'t valid. Fix the spec block, or post plain text.', isError: true })
  const top = { platform: 'discord', chat_id: '100', chat_name: '#general' }
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]), [
    { agentId: 'ag_hubagent', place: top, text: 'Digest for today.', card: CARD },
    { agentId: 'ag_hubagent', place: { ...top, thread_id: '9700' }, text: '', card: CARD },
  ])
  const logged = await db.selectFrom('agent_post').select('text').where('agent_id', '=', 'ag_hubagent').orderBy('seq', 'desc').limit(2).execute()
  assert.deepEqual(logged.map((row) => row.text), ['**Prod is up**\nErrors: 0', 'Digest for today.\n\n**Prod is up**\nErrors: 0'])
  target.mock.restore()
  sent.mock.restore()
})

test('a turn whose agent never answered is not run again, so a person waits one start-up at most; other failures are retried', () => {
  assert.equal(retryable(new HttpError(502, 'Runner isn\'t answering. Try again, or stop it and start it again.')), false)
  assert.equal(retryable(new HttpError(500, 'The database is busy.')), true)
  assert.equal(retryable(new Error('socket hang up')), true)
})
