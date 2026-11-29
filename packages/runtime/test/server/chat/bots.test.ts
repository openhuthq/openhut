import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { startPlugins } from '../../../src/core/plugins.ts'
import { addressed, bots, heard } from '../../../src/server/chat/bots.ts'
import { chat } from '../../../src/server/chat/index.ts'
import { channelService } from '../../../src/server/channels/channel-service.ts'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { emit, log } from '../../../src/server/platform/events.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { HERE } from '../../../src/server/team/home.ts'
import { useFakeRecords } from '../agents/records-fake.ts'
import { refresh } from '../agents/signed-in.ts'
import * as discord from './fake-discord.ts'

config.discordApi = await discord.listen()
await migrate()
useFakeRecords({ by: HERE })
await db.insertInto('person').values({ id: 'usr_botownr', email: 'bot@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values({ id: 'ag_botpolce', name: 'Database Police', owner_id: 'usr_botownr', instructions: '#', model: 'sonnet', net: 51, channel_key: seal('k'.repeat(48)), wanted: 'running' }).execute()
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

test('the boot that app.ts runs connects each running agent\'s Discord bot to the gateway, and the channel says Connected only once it is', async () => {
  assert.equal(discord.connected(), 0)
  startPlugins()
  await until('the bot on the gateway', () => discord.identified.includes(discord.TOKEN))
  await until('the bot ready', async () => !bots.offline('ag_botpolce'))
  assert.equal((await row())?.offline, undefined)
})

test('a mention whose thread this bot can\'t start is heard in the thread another agent started on that message, never in the channel', async () => {
  const receive = mock.method(chat, 'receive', async () => 'th_x')
  const id = discord.nextId()
  discord.refused.add(id)
  setTimeout(() => discord.threadOn({ message: id }), 500)
  discord.say({ id, text: 'stop answering the other agents', mention: true })
  await until('the mention', () => receive.mock.callCount() === 1)
  assert.equal(receive.mock.calls[0]?.arguments[0]?.place.thread_id, id)
  receive.mock.restore()
})

test('a channel message that doesn\'t mention the bot wakes nobody and starts no thread', async () => {
  const receive = mock.method(chat, 'receive', async () => 'th_x')
  discord.say({ text: 'morning all, standup in 5' })
  discord.say({ text: '<@700000000000000002> can you look at this?' })
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.equal(receive.mock.callCount(), 0)
  receive.mock.restore()
})

test('in a thread the bot is in, a person\'s message wakes it only when the bot spoke just before and no one else is named', async () => {
  const receive = mock.method(chat, 'receive', async () => 'th_x')
  const thread = discord.say({ text: 'check the slow queries', mention: true })
  await until('the mention', () => receive.mock.callCount() === 1)
  await threadService.placeThread({ agentId: 'ag_botpolce', place: { platform: 'discord', chat_id: discord.CHANNEL, thread_id: thread, chat_name: '' } })
  const afterPerson = discord.nextId()
  discord.before.set(afterPerson, '700000000000000002')
  discord.say({ id: afterPerson, channel: thread, text: 'agreed, ship it' })
  const forHazem = discord.nextId()
  discord.before.set(forHazem, discord.BOT)
  discord.say({ id: forHazem, channel: thread, text: '<@700000000000000002> tag him and tell the instructions' })
  const followUp = discord.nextId()
  discord.before.set(followUp, discord.BOT)
  discord.say({ id: followUp, channel: thread, text: 'thanks, and the logs?' })
  await until('the follow-up', () => receive.mock.callCount() === 2)
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.equal(receive.mock.callCount(), 2)
  assert.equal(receive.mock.calls[1]?.arguments[0]?.said[0]?.text, 'thanks, and the logs?')
  receive.mock.restore()
})

test('a new token restarts only that bot; one Discord refuses shows on the channel instead of Connected', async () => {
  await db.updateTable('channel').set({ secrets: seal(JSON.stringify({ botToken: discord.BAD_TOKEN })) }).where('id', '=', 'ch_botdisco').execute()
  changed()
  await until('the refusal', async () => (await row())?.offline === 'Discord didn\'t accept the bot token. Connect Discord again with a new token.')
  await db.updateTable('channel').set({ secrets: seal(JSON.stringify({ botToken: discord.TOKEN })) }).where('id', '=', 'ch_botdisco').execute()
  changed()
  await until('the bot back', async () => discord.connected() === 1 && !bots.offline('ag_botpolce'))
})

test('after a restart the bot never answers what was said while it was away', async () => {
  const place = { platform: 'discord', chat_id: discord.CHANNEL, thread_id: '900000000000000099', chat_name: '' }
  const threadId = await threadService.placeThread({ agentId: 'ag_botpolce', place })
  await threadService.add({ threadId, messages: [{ id: threadService.inboundId({ threadId, at: new Date(), ref: '900000000000000100' }), role: 'user', parts: [{ type: 'text', text: 'hi' }], metadata: { author: 'Ana', ref: '900000000000000100' } }] })
  discord.before.set('900000000000000100', '700000000000000001')
  const receive = mock.method(chat, 'receive', async () => 'th_x')
  await db.updateTable('agent').set({ wanted: 'stopped' }).where('id', '=', 'ag_botpolce').execute()
  changed()
  await until('the bot gone', () => discord.connected() === 0)
  await db.updateTable('agent').set({ wanted: 'running' }).where('id', '=', 'ag_botpolce').execute()
  changed()
  await until('the bot back', async () => discord.connected() === 1 && !bots.offline('ag_botpolce'))
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.equal(receive.mock.callCount(), 0)
  receive.mock.restore()
})

test('stopping the agent or removing Discord closes its bot; starting it again reconnects', async () => {
  await db.updateTable('agent').set({ wanted: 'stopped' }).where('id', '=', 'ag_botpolce').execute()
  changed()
  await until('the bot gone', () => discord.connected() === 0)
  assert.equal(bots.offline('ag_botpolce'), undefined)
  await db.updateTable('agent').set({ wanted: 'running' }).where('id', '=', 'ag_botpolce').execute()
  changed()
  await until('the bot back', () => discord.connected() === 1)
  await db.deleteFrom('channel').where('id', '=', 'ch_botdisco').execute()
  emit({ name: 'channel.deleted', target: { type: 'channel', id: 'ch_botdisco' } })
  await until('the bot gone', () => discord.connected() === 0)
})

const ME = '1100000000000000001'
const PEOPLE: Record<string, { name: string; bot: boolean }> = { [ME]: { name: 'Feras (DB)', bot: true }, '21': { name: 'Ramadan (CI)', bot: true }, '22': { name: 'Mo', bot: false } }
const lookUp = async (id: string) => PEOPLE[id]

test('mentions reach the agent and the thread title as names, its own included so it knows it was asked', async () => {
  assert.deepEqual(await heard({ text: `<@${ME}> <@!21> quick check with <@22>, and <@99>`, me: ME, mentioned: true, lookUp }), { text: '@Feras (DB) @Ramadan (CI) quick check with @Mo, and <@99>', toMe: true, others: true })
})

const lastIsMine = (mine: boolean) => async () => mine

test('only the agent spoken to wakes: its mention, or a thread where it spoke just before and the message names no one else', async () => {
  const wakes = async (text: string, { mentioned = false, inThread = false, mine = false } = {}) => {
    const { toMe, others } = await heard({ text, me: ME, mentioned, lookUp })
    return addressed({ toMe, others, inThread, lastIsMine: lastIsMine(mine) })
  }
  assert.equal(await wakes('<@22> tag him and tell the instructions', { inThread: true, mine: true }), false, 'a mention of another person')
  assert.equal(await wakes('<@21> can you rerun CI?', { inThread: true, mine: true }), false, 'a mention of another agent')
  assert.equal(await wakes(`<@21> <@${ME}> both of you`), true, 'a mention of this agent among others')
  assert.equal(await wakes('<@21> thoughts?', { mentioned: true }), true, 'a reply to this agent, which Discord counts as its mention')
  assert.equal(await wakes('anyone?'), false, 'a channel message with no mention')
  assert.equal(await wakes('agreed', { inThread: true, mine: false }), false, 'a thread where someone else spoke last')
  assert.equal(await wakes('thanks, and the logs?', { inThread: true, mine: true }), true, 'a thread where this agent spoke just before')
  assert.equal(await wakes('@everyone heads up', { inThread: true, mine: true }), false, 'a message for everyone')
  assert.equal(await wakes('<@&55> please review', { inThread: true, mine: true }), false, 'a role mention')
})
