import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { validatorCompiler } from 'fastify-type-provider-zod'
import type { SendChat } from '@openhut/common/threads/thread.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { asks } from '../../src/core/asks.ts'
import { inbox } from '../../src/plugins/inbox/inbox.ts'
import { botService } from '../../src/server/bots/bot-service.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { answerErrors } from '../../src/server/platform/http-error.ts'
import { actingAs } from '../../src/server/team/identity.ts'
import { threadController } from '../../src/server/threads/thread-controller.ts'
import { threadService } from '../../src/server/threads/thread-service.ts'
import { fakeAgentd, refresh, signIn } from '../server/bots/signed-in.ts'
import { addPeople } from '../server/people.ts'
import { fakeLoop } from '../helpers/fake-loop.ts'

fakeAgentd()
await migrate()
const mo = { id: 'usr_yesmoown', email: 'mo@example.com', role: 'owner' as const }
const ana = { id: 'usr_yesanaaa', email: 'ana@example.com', role: 'member' as const }
await addPeople([mo, ana].map((each) => ({ ...each, name: each.email, removed_at: null })))
signIn()
await refresh()

let during: ((session: string) => Promise<unknown>) | undefined
let spoken = 'It’s on the card below.'
const heard: string[] = []
fakeLoop(async ({ session, text }) => {
  if (/\.(title|learn)/.test(session)) return undefined
  heard.push(text)
  const work = during
  during = undefined
  await work?.(session)
  return spoken
})

const app = Fastify()
app.setValidatorCompiler(validatorCompiler)
answerErrors(app)
await app.register(threadController, { prefix: '/api/threads' })
const signedIn = { authorization: 'Bearer test-key' }

const CARD = { typed_yes: true, title: 'Send the weekly note now?', text: 'It is ready.', actions: [{ label: 'Yes, send it', reply: 'Send the note.' }, { label: 'Not yet', reply: 'Hold it.' }] }
let count = 0
const body = ({ text = 'yes', ...rest }: { text?: string } & Partial<SendChat> = {}): SendChat => ({ trigger: 'submit-message', message: { id: `m${++count}`, role: 'user', parts: [{ type: 'text', text }] }, ...rest })

async function asked({ kind = 'send_card', input = CARD, more = 0 }: { kind?: string; input?: object; more?: number } = {}) {
  await db.deleteFrom('ask').execute()
  const bot = await botService.create({ actor: mo, name: `Note ${++count}`, shared: true })
  const ids: string[] = []
  during = async (session) => {
    for (let at = 0; at <= more; at++) {
      const text = await asks.create({ botId: bot.id, kind, input: at ? { ...input, title: `Another question ${at}?` } : input, description: 'Needed for the job', origin: { platform: 'api_server', chat_id: session } })
      ids.push(/ask_[a-z0-9]+/.exec(text)?.[0] ?? '')
    }
  }
  await inbox.receive({ botId: bot.id, where: bot.id, said: [{ ref: `ask${count}`, at: new Date(), author: mo.email, text: 'Is the note ready?', meta: { personId: mo.id } }] })
  const messages = async () => (await threadService.get({ actor: mo, id: bot.id })).messages
  const typedAfter = (await messages()).at(-1)!.id
  const status = async () => (await db.selectFrom('ask').select('status').where('id', '=', ids[0]!).executeTakeFirstOrThrow()).status
  heard.length = 0
  return { botId: bot.id, typedAfter, status, messages }
}

test('a plain yes, typed in the app by the person asked, answers the one open question', async () => {
  const { botId, typedAfter, status, messages } = await asked()
  const sent = await app.inject({ method: 'POST', url: `/api/threads/${botId}/messages`, headers: signedIn, payload: body({ text: 'Yes!', typedAfter }) })
  assert.equal(sent.statusCode, 200, sent.body)
  assert.equal(await status(), 'done')
  assert.equal(heard.length, 1, 'the bot hears the answer, not the word as well')
  assert.match(heard[0]!, /answered "Send the weekly note now\?":\n\nSend the note\./)
  assert.deepEqual((await messages()).slice(-2).map((each) => replyText(each.parts)), ['Yes!', 'It’s on the card below.'])
})

test('nothing but the signed-in person\'s own typing in the app counts as a yes', async () => {
  const { botId, typedAfter, status } = await asked()
  const url = `/api/threads/${botId}/messages`
  await actingAs(mo, async (headers) => { await app.inject({ method: 'POST', url, headers, payload: body({ typedAfter }) }) })
  assert.equal(await status(), 'open', 'an MCP app acting for the person')

  for (const [who, from] of [['a bot', { author: 'Growth', meta: {} }], ['a webhook', { author: 'GitHub', meta: { wake: true, source: 'github' } }], ['Slack', { author: mo.email, meta: { personId: mo.id } }], ['a routine', { author: 'Daily', meta: { wake: true, silent: true } }]] as const) {
    await inbox.receive({ botId, where: botId, said: [{ ref: `other${++count}`, at: new Date(), text: 'yes', ...from }] })
    assert.equal(await status(), 'open', who)
  }
})

test('a yes that might mean something else is an ordinary message', async () => {
  const cases: [string, { more?: number; send: (typedAfter: string) => SendChat; actor?: typeof mo | typeof ana }][] = [
    ['a button, a suggestion or a retry', { send: () => body() }],
    ['an older screen', { send: () => body({ typedAfter: 'msg_older' }) }],
    ['two open questions', { more: 1, send: (typedAfter) => body({ typedAfter }) }],
    ['another person', { actor: ana, send: (typedAfter) => body({ typedAfter }) }],
    ['more words', { send: (typedAfter) => body({ text: 'yes, but only to Ana', typedAfter }) }],
    ['a reply to another message', { send: (typedAfter) => body({ typedAfter, replyTo: { kind: 'message', id: typedAfter } }) }],
    ['a file', { send: (typedAfter) => ({ ...body(), typedAfter, message: { id: 'mfile', role: 'user', parts: [{ type: 'text', text: 'yes' }, { type: 'file', url: '/yes.txt' }] } }) }],
  ]
  for (const [why, { more, send, actor = mo }] of cases) {
    const { botId, typedAfter, status } = await asked({ more })
    assert.equal(await asks.typedYes({ actor, threadId: botId, body: send(typedAfter) }), false, why)
    assert.equal(await status(), 'open', why)
  }
})

test('a payment, a deletion, a permission, a key or a sign-in keeps its button, and the bot says so without asking the model', async () => {
  const yes = (title: string, reply = 'Go ahead.') => ({ input: { typed_yes: true, title, actions: [{ label: 'Yes', reply }, { label: 'No', reply: 'Leave it.' }] } })
  const risky: [string, { kind?: string; input: object }][] = [
    ['a payment', yes('Settle the bill with Acme?')], ['money', yes('Send Acme the $400?')], ['a deletion', yes('Remove the old rows?')], ['a deletion only the reply names', yes('All good?', 'Delete the table.')],
    ['a permission', yes('Let Ana have access?')], ['always allow', yes('Do this every time?', 'Always allow it.')], ['a key', yes('Rotate the API key?')], ['a sign-in', yes('Should I log in for you?')],
    ['no button that says yes', { input: { typed_yes: true, title: 'How should I send it?', actions: [{ label: 'By email', reply: 'Email.' }] } }],
    ['two that do', { input: { typed_yes: true, title: 'Send the note?', actions: [{ label: 'Yes, now', reply: 'Now.' }, { label: 'Yes, later', reply: 'Later.' }] } }],
    ['words they can still edit', { input: { ...CARD, draft: 'Hi all' } }],
    ['a bot that did not say a typed yes is fine', { input: { ...CARD, typed_yes: undefined } }],
    ...[
      'Reimburse Sam?', 'Give Acme a discount?', 'Tip the driver?', 'Upgrade us to Pro?', 'Renew for a year?', 'Book the flight?', 'Prepay the hotel?', 'Withdraw it?', 'Donate it?', 'Send 40 of them?',
      'Unsubscribe them?', 'Deactivate Sam?', 'Revert it?', 'Roll back the last one?', 'Shut down the old one?', 'Kill the old project?', 'Get rid of the list?', 'Empty the bin?', 'Merge the two?', 'Force push?', 'Close it?', 'Prune the backups?', 'Undo the import?', 'Replace the list?',
      'Make Sam an owner?', 'Add Sam to the team?', 'Give Sam the PIN?', 'Text Sam the code?', 'Do it every time?', 'Stop asking me about this?', '¿Borrar todo?', 'Alle löschen?', 'حذف الكل؟',
    ].map((title): [string, { input: object }] => [title, yes(title)]),
    ['an approval', { kind: 'add_webhook', input: { name: 'Alerts' } }],
  ]
  for (const [why, ask] of risky) {
    const { botId, typedAfter, status, messages } = await asked(ask)
    assert.equal(await asks.typedYes({ actor: mo, threadId: botId, body: body({ typedAfter }) }), true, why)
    assert.equal(await status(), 'open', why)
    assert.equal(heard.length, 0, why)
    assert.match(replyText((await messages()).at(-1)!.parts), /Please use the button on the card below\.$/, why)
  }
})

const NEEDS_BUTTON = 'I can’t take a typed yes for this one. Please use the button on the card below.'

test('a yes also needs the button when the reply above the card asks something in words, and every time it is typed again', async (t) => {
  t.after(() => { spoken = 'It’s on the card below.' })
  for (const words of ['Should I also tidy the old list?', 'I will remove the old list too.']) {
    spoken = words
    const { botId, typedAfter, status, messages } = await asked()
    let after = typedAfter
    for (const round of ['first', 'second']) {
      assert.equal(await asks.typedYes({ actor: mo, threadId: botId, body: body({ typedAfter: after }) }), true, round)
      const last = (await messages()).at(-1)!
      assert.deepEqual([await status(), replyText(last.parts), heard.length], ['open', NEEDS_BUTTON, 0], round)
      assert.deepEqual(last.parts.filter((part) => part.type === 'data-asks').map((part) => part.data), [[(await db.selectFrom('ask').select('id').executeTakeFirstOrThrow()).id]], 'the card moves under it')
      after = last.id
    }
  }
})

test('a card that hangs under no message is drawn at the end of the chat, so a typed yes counts for it; one further up does not', async () => {
  const { botId, status, messages } = await asked()
  await inbox.receive({ botId, where: botId, said: [{ ref: 'later', at: new Date(), author: ana.email, text: 'How is the weather?', meta: { personId: ana.id } }] })
  const typedAfter = (await messages()).at(-1)!.id
  assert.equal(await asks.typedYes({ actor: mo, threadId: botId, body: body({ typedAfter }) }), false, 'the card is above another answer')
  const holder = (await messages()).find((each) => each.parts.some((part) => part.type === 'data-asks'))!
  await threadService.save({ threadId: botId, message: { ...holder, parts: holder.parts.filter((part) => part.type !== 'data-asks') } })
  assert.equal(await asks.typedYes({ actor: mo, threadId: botId, body: body({ typedAfter }) }), true)
  assert.equal(await status(), 'done')
})

test('a question the bot asked elsewhere counts only for a person who sees its card in this chat', async () => {
  for (const [actor, took] of [[ana, true], [mo, false]] as const) {
    const { botId, typedAfter } = await asked()
    const row = await db.updateTable('ask').set({ member_id: actor.id }).returningAll().executeTakeFirstOrThrow()
    await db.insertInto('ask').values({ ...row, id: 'ask_inslack', member_id: null, origin: JSON.stringify({ platform: 'slack', chat_id: 'C123' }) }).execute()
    assert.equal(await asks.typedYes({ actor, threadId: botId, body: body({ typedAfter }) }), took, actor.email)
  }
})
