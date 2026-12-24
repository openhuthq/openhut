import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { startPlugins } from '../../../src/core/plugins.ts'
import { discordBots, named, progressLine } from '../../../src/plugins/channels/discord-bots.ts'
import { workFeed } from '../../../src/server/threads/work.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { channelService } from '../../../src/plugins/channels/channel-service.ts'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { emit } from '../../../src/server/platform/events.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { refresh } from '../../server/bots/signed-in.ts'
import * as discord from './fake-discord.ts'
import { addPeople } from '../../server/people.ts'

config.discordApi = await discord.listen()
await migrate()
await addPeople({ id: 'usr_botownr', email: 'bot@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_botpolce', name: 'Database Police', owner_id: 'usr_botownr', instructions: '#', model: 'sonnet', net: 51, channel_key: seal('k'.repeat(48)), awake: true }).execute()
await db.insertInto('channel').values({ id: 'ch_botdisco', agent_id: 'ag_botpolce', kind: 'discord', status: 'connected', account: '@pulse', owner_address: '', open: false, allowed: discord.CHANNEL, secrets: seal(JSON.stringify({ botToken: discord.TOKEN })) }).execute()
await refresh()
test.after(() => discord.close())

const until = async (what: string, ok: () => boolean | Promise<boolean>) => {
  for (const end = Date.now() + 15_000; !(await ok());) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}
const row = async () => (await channelService.list({ agentId: 'ag_botpolce' })).find((each) => each.kind === 'discord')
const changed = () => emit({ name: 'agent.applied', target: { type: 'agent', id: 'ag_botpolce' } })

test('the boot that app.ts runs connects each running bot\'s Discord bot to the gateway, and the channel says Connected only once it is', async () => {
  assert.equal(discord.connected(), 0)
  startPlugins()
  await until('the bot on the gateway', () => discord.identified.includes(discord.TOKEN))
  await until('the bot ready', async () => !discordBots.offline('ag_botpolce'))
  assert.equal((await row())?.offline, undefined)
})

test('a mention whose thread this bot can\'t start is heard in the thread another bot started on that message, never in the channel', async () => {
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  const id = discord.nextId()
  discord.refused.add(id)
  setTimeout(() => discord.threadOn({ message: id }), 500)
  discord.say({ id, text: 'stop answering the other bots', mention: true })
  await until('the mention', () => receive.mock.callCount() === 1)
  assert.equal((receive.mock.calls[0]?.arguments[0]?.where as { thread_id?: string }).thread_id, id)
  receive.mock.restore()
})

test('a channel message that doesn\'t mention the bot wakes nobody and starts no thread', async () => {
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  discord.say({ text: 'morning all, standup in 5' })
  discord.say({ text: '<@700000000000000002> can you look at this?' })
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.equal(receive.mock.callCount(), 0)
  receive.mock.restore()
})

test('a mention of the bot or its role wakes it; another bot\'s message never does, even one that mentions it', async () => {
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  discord.say({ text: 'own this https://github.com/acme/app/actions/runs/46366224417', mention: true })
  await until('the mention', () => receive.mock.callCount() === 1)
  assert.equal(receive.mock.calls[0]?.arguments[0]?.title, 'own this')
  discord.say({ text: `<@&${discord.DISCORD_BOT_ROLE}> and the replicas?`, role: true })
  await until('the role mention', () => receive.mock.callCount() === 2)
  discord.say({ text: 'A trial email failed to send', author: 'ben', bot: true, mention: true })
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.equal(receive.mock.callCount(), 2)
  receive.mock.restore()
})

test('in a thread the bot is in, every message reaches the thread, but only one that mentions it wakes it', async () => {
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  const thread = discord.say({ text: 'check the slow queries', mention: true })
  await until('the mention', () => receive.mock.callCount() === 1)
  await threadService.placeThread({ botId: 'ag_botpolce', place: { platform: 'discord', chat_id: discord.CHANNEL, thread_id: thread, chat_name: '' } })
  const untagged = discord.say({ channel: thread, text: 'thanks, and the logs?' })
  await until('the untagged message', () => receive.mock.callCount() === 2)
  const asked = discord.say({ channel: thread, text: 'and the logs?', mention: true })
  await until('the mention in the thread', () => receive.mock.callCount() === 3)
  await until('👀 on the mention', () => discord.reacted.some((each) => each.message === asked && each.emoji === '👀'))
  assert.ok(!discord.reacted.some((each) => each.message === untagged), 'only a mention gets 👀, not an untagged message')
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.equal(receive.mock.callCount(), 3)
  const [heard, mention] = [receive.mock.calls[1]?.arguments[0], receive.mock.calls[2]?.arguments[0]]
  assert.equal(heard?.said[0]?.text, 'thanks, and the logs?')
  assert.equal(heard?.said[0]?.meta?.overheard, true, 'an untagged message is kept without waking the bot')
  assert.equal((mention?.where as { thread_id?: string }).thread_id, thread)
  assert.equal(mention?.said[0]?.text, '@Database Police and the logs?')
  assert.equal(mention?.said[0]?.meta?.overheard, undefined)
  assert.deepEqual(mention?.said[0]?.meta?.mentions, [{ id: discord.DISCORD_BOT, kind: 'agent', name: 'Database Police' }], 'the mention is saved with the bot it names')
  receive.mock.restore()
})

test('tagged into a thread that was already going, the bot brings what was said before without waking on it', async () => {
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  const thread = discord.say({ text: 'opens the thread', mention: true })
  await until('the thread', () => receive.mock.callCount() === 1)
  const past = (content: string, bot = false) => ({ id: discord.nextId(), channel_id: thread, type: 0, content, author: { id: bot ? discord.DISCORD_BOT : '700000000000000002', username: 'ben', global_name: 'Ben', bot }, timestamp: new Date().toISOString(), attachments: [], embeds: [], mentions: [] })
  discord.history.set(thread, [past('Alert: disk full', true), past(`<@${discord.DISCORD_BOT}> broke login`)])
  discord.say({ channel: thread, text: 'can you read that?', mention: true })
  await until('the mention', () => receive.mock.callCount() === 2)
  const heard = receive.mock.calls[1]?.arguments[0]
  assert.deepEqual(heard?.said.map((each) => [each.author, each.text, each.meta?.overheard]), [['Ben', '@Database Police broke login', true], ['Ben', 'Alert: disk full', true], ['Ana', '@Database Police can you read that?', undefined]])
  await threadService.placeThread({ botId: 'ag_botpolce', place: { platform: 'discord', chat_id: discord.CHANNEL, thread_id: thread, chat_name: '' } })
  discord.say({ channel: thread, text: 'and now?', mention: true })
  await until('the next mention', () => receive.mock.callCount() === 3)
  assert.deepEqual(receive.mock.calls[2]?.arguments[0]?.said.map((each) => each.text), ['@Database Police broke login', '@Database Police and now?'], 'bots\' own posts are saved already')
  receive.mock.restore()
})

test('a card button clicked in Discord reaches the bot as the person\'s reply, the button\'s label', async () => {
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  discord.click({ customId: 'ok\nApprove' })
  await until('the click', () => receive.mock.callCount() === 1)
  const heard = receive.mock.calls[0]?.arguments[0]
  assert.equal(heard?.said[0]?.text, 'Approve')
  assert.equal(heard?.said[0]?.author, 'Ana')
  assert.deepEqual(heard?.said[0]?.meta?.to, ['ag_botpolce'])
  receive.mock.restore()
})

test('an untagged message is saved in the thread but wakes no bot', async () => {
  const where = { platform: 'discord', chat_id: discord.CHANNEL, thread_id: '900000000000000077', chat_name: '' }
  const threadId = await inbox.receive({ botId: 'ag_botpolce', where, said: [{ ref: '900000000000000078', at: new Date(), author: 'Ana', text: 'context for later', meta: { to: [], overheard: true } }] })
  assert.ok((await threadService.messages(threadId)).some((each) => each.message.parts.some((part) => part.type === 'text' && part.text === 'context for later')))
  assert.deepEqual((await threadService.outstanding(threadId)).agents, [])
})

test('while it works, the bot keeps one progress line in the thread like the web\'s, and swaps 👀 for ✅ when it\'s done', async () => {
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  const thread = discord.say({ text: 'consolidate the changelogs', mention: true })
  await until('the mention', () => receive.mock.callCount() === 1)
  receive.mock.restore()
  const threadId = await threadService.placeThread({ botId: 'ag_botpolce', place: { platform: 'discord', chat_id: discord.CHANNEL, thread_id: thread, chat_name: '' } })
  const call = (status: 'running' | 'done' | 'failed', n: number) => ({ id: `c${n}`, tool: 'web_search', app: null, kind: 'read' as const, label: 'Search the web', past: 'Searched the web', ms: 0, status })
  const stop = await discordBots.typing({ threadId, botId: 'ag_botpolce' })
  workFeed.show({ threadId, botId: 'ag_botpolce', work: { calls: [call('running', 1)], ms: 0 } })
  await until('the progress line', () => discord.sent.some((each) => each.channel === thread && each.content.startsWith('-# ⏳ Searched the web')))
  workFeed.show({ threadId, botId: 'ag_botpolce', work: { calls: [call('done', 1), call('done', 2), call('failed', 3)], ms: 4_000 } })
  await stop()
  assert.equal(discord.sent.filter((each) => each.channel === thread && each.content.startsWith('-#')).length, 1, 'one line, edited in place')
  assert.equal(discord.edited.at(-1)?.content, '-# ✓ Searched the web twice · 4s · 1 failed')
  assert.ok(discord.reacted.some((each) => each.message === thread && each.emoji === '👀' && each.removed))
  assert.ok(discord.reacted.some((each) => each.message === thread && each.emoji === '✅' && !each.removed))
})

test('a turn that used no tools posts no progress line', async () => {
  assert.equal(progressLine({ work: { calls: [], ms: 900 }, done: true }), '')
  assert.equal(progressLine({ work: { calls: [], ms: 900, error: 'x' }, done: true }), '')
})

test('a new token restarts only that bot; one Discord refuses shows on the channel instead of Connected', async () => {
  await db.updateTable('channel').set({ secrets: seal(JSON.stringify({ botToken: discord.BAD_TOKEN })) }).where('id', '=', 'ch_botdisco').execute()
  changed()
  await until('the refusal', async () => (await row())?.offline === 'Discord didn\'t accept the bot token. Connect Discord again with a new token.')
  await db.updateTable('channel').set({ secrets: seal(JSON.stringify({ botToken: discord.TOKEN })) }).where('id', '=', 'ch_botdisco').execute()
  changed()
  await until('the bot back', async () => discord.connected() === 1 && !discordBots.offline('ag_botpolce'))
})

test('after a restart the bot never answers what was said while it was away', async () => {
  const place = { platform: 'discord', chat_id: discord.CHANNEL, thread_id: '900000000000000099', chat_name: '' }
  const threadId = await threadService.placeThread({ botId: 'ag_botpolce', place })
  await threadService.add({ threadId, messages: [{ id: threadService.inboundId({ threadId, at: new Date(), ref: '900000000000000100' }), role: 'user', parts: [{ type: 'text', text: 'hi' }], metadata: { author: 'Ana', ref: '900000000000000100' } }] })
  const receive = mock.method(inbox, 'receive', async () => 'th_x')
  await db.updateTable('channel').set({ status: 'linking' }).where('agent_id', '=', 'ag_botpolce').execute()
  changed()
  await until('the bot gone', () => discord.connected() === 0)
  await db.updateTable('channel').set({ status: 'connected' }).where('agent_id', '=', 'ag_botpolce').execute()
  changed()
  await until('the bot back', async () => discord.connected() === 1 && !discordBots.offline('ag_botpolce'))
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.equal(receive.mock.callCount(), 0)
  receive.mock.restore()
})

test('a sleeping bot keeps its bot; removing Discord closes it', async () => {
  await db.updateTable('agent').set({ awake: false }).where('id', '=', 'ag_botpolce').execute()
  changed()
  await new Promise((resolve) => setTimeout(resolve, 500))
  assert.equal(discord.connected(), 1)
  assert.equal(discordBots.offline('ag_botpolce'), undefined)
  await db.deleteFrom('channel').where('id', '=', 'ch_botdisco').execute()
  emit({ name: 'channel.deleted', target: { type: 'channel', id: 'ch_botdisco' } })
  await until('the bot gone', () => discord.connected() === 0)
})

const ME = '1100000000000000001'
const NAMES: Record<string, string> = { [ME]: 'Feras (DB)', '21': 'Ramadan (CI)', '22': 'Mo' }
const lookUp = async (id: string) => NAMES[id]

test('mentions reach the bot and the thread title as names, its own included so it knows it was asked', async () => {
  assert.equal(await named({ text: `<@${ME}> <@!21> quick check with <@22>, and <@99>`, lookUp }), '@Feras (DB) @Ramadan (CI) quick check with @Mo, and <@99>')
})

test('a message\'s mentions are saved with their names: bots by their bot, people, roles and channels, each once', async () => {
  const { mentionsOf } = await import('../../../src/plugins/channels/discord-bots.ts')
  const names: Record<string, string> = { u1: 'Mo Abu', r1: 'oncall', c1: 'eng' }
  const lookUp = (prefix: string) => async (id: string) => names[`${prefix}${id}`]
  const mentions = await mentionsOf({
    text: '<@111> and <@!222>, ask <@&333> in <#444>. Again <@111>, and <@999>.',
    bots: new Map([['111', 'CI Fixer']]),
    lookUp: { person: (id) => lookUp('u')(id === '222' ? '1' : id), role: (id) => lookUp('r')(id === '333' ? '1' : id), channel: (id) => lookUp('c')(id === '444' ? '1' : id) },
  })
  assert.deepEqual(mentions, [
    { id: '111', kind: 'agent', name: 'CI Fixer' },
    { id: '222', kind: 'person', name: 'Mo Abu' },
    { id: '333', kind: 'role', name: 'oncall' },
    { id: '444', kind: 'channel', name: 'eng' },
  ], 'one entry per mention, unknown names left out')
})
