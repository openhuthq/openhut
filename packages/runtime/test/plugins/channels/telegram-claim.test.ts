import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { config } from '../../../src/server/platform/config.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { channelService } from '../../../src/plugins/channels/channel-service.ts'
import { inbound, telegramSecret } from '../../../src/plugins/channels/inbound.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { addPeople } from '../../server/people.ts'

const sent: { chat_id: number; text: string }[] = []
const telegram = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', () => {
    const reply = (result: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result }))
    if (req.url?.includes('/getMe')) return reply({ username: 'juniper_test_bot' })
    if (req.url?.includes('/sendMessage')) { sent.push(JSON.parse(raw)); return reply({ message_id: sent.length }) }
    res.writeHead(404).end()
  })
}).listen(0, '127.0.0.1')
await new Promise((resolve) => telegram.once('listening', resolve))
Object.assign(config, { telegramApi: `http://127.0.0.1:${(telegram.address() as AddressInfo).port}` })

fakeAgentd()
test.mock.method(chat, 'flush', async () => undefined)
await migrate()
await addPeople({ id: 'usr_tgowner1', email: 'tg@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values([
  { id: 'ag_tgclaim1', name: 'Juniper', owner_id: 'usr_tgowner1', instructions: '#', model: 'claude:sonnet', net: 74, channel_key: seal('k'.repeat(48)), awake: false },
  { id: 'ag_tgclaim2', name: 'Rover', owner_id: 'usr_tgowner1', instructions: '#', model: 'claude:sonnet', net: 75, channel_key: seal('k'.repeat(48)), awake: false },
  { id: 'ag_tgclaim3', name: 'Moss', owner_id: 'usr_tgowner1', instructions: '#', model: 'claude:sonnet', net: 76, channel_key: seal('k'.repeat(48)), awake: false },
]).execute()
signIn({ email: 'tg@example.com' })
await refresh()
const actor = { id: 'usr_tgowner1', email: 'tg@example.com', role: 'owner' as const }
const token = '7381920465:AAHk2QxxxxxxxxxxxxxxxxxxxxxxxxxxXx9Lw'
const message = (id: number, text: string, from: number, name: string) => ({ update_id: id, message: { message_id: id, date: 1_765_000_000 + id, text, chat: { id: from, type: 'private' }, from: { id: from, first_name: name } } })
const hook = (botId: string, body: unknown) => inbound.telegram({ botId, headers: { 'x-telegram-bot-api-secret-token': telegramSecret(botId) }, body })

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await read()
    if (ok(value)) return value
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('timed out')
}

let channelId = ''

test('a bot token alone makes a linking channel with a one-time Start link, and the first tap with that code owns it', async () => {
  const made = await channelService.create({ actor, kind: 'telegram', agentId: 'ag_tgclaim1', botToken: token, open: false, allowed: [] })
  channelId = made.id
  assert.equal(made.status, 'linking')
  assert.equal(made.account, '@juniper_test_bot')
  const code = /^https:\/\/t\.me\/juniper_test_bot\?start=([\w-]{22})$/.exec(made.qr ?? '')?.[1] ?? ''
  assert.ok(code, made.qr ?? 'no link')
  assert.equal((await channelService.get({ actor, id: made.id })).qr, made.qr)
  const stranger = { ...actor, id: 'usr_tgstrang', email: 'someone@example.com', role: 'member' as const }
  await assert.rejects(channelService.get({ actor: stranger, id: made.id }), { status: 404 })
  await db.updateTable('agent').set({ shared: true }).where('id', '=', 'ag_tgclaim1').execute()
  assert.equal((await channelService.get({ actor: stranger, id: made.id })).qr, null)
  await db.updateTable('agent').set({ shared: false }).where('id', '=', 'ag_tgclaim1').execute()

  await hook('ag_tgclaim1', message(1, '/start not-the-right-code-at-all', 555551111, 'Eve'))
  await hook('ag_tgclaim1', message(2, `/start ${code}`, 123456789, 'Sam'))
  const owned = await channelService.get({ actor, id: made.id })
  assert.equal(owned.ownerAddress, '123456789')
  assert.deepEqual(owned.names, { 123456789: 'Sam' })
  assert.deepEqual(sent.map((each) => [each.chat_id, each.text]), [[555551111, 'That link expired or was already used. Open the newest one in OpenHut.'], [123456789, 'Hi Sam, you\'re in. Ask me anything.']])
  assert.deepEqual((await codesOf(made.id)), [], 'no claim code outlives the claim')
})

test('an invite link lets one more person in, once', async () => {
  const invite = await channelService.telegramInvite({ actor, id: channelId })
  const code = /\?start=([\w-]{22})$/.exec(invite.url)?.[1] ?? ''
  assert.ok(code)
  const alex = { userId: '987654321', name: 'Alex', chatId: 987654321 }
  assert.deepEqual(await channelService.telegramJoin({ botId: 'ag_tgclaim1', code, person: alex }), { object: 'telegram_join', joined: true })
  const channel = await channelService.get({ actor, id: channelId })
  assert.deepEqual(channel.allowed, ['987654321'])
  assert.equal(channel.names?.['987654321'], 'Alex')
  await assert.rejects(channelService.telegramJoin({ botId: 'ag_tgclaim1', code, person: alex }), /expired or was already used/)
  assert.equal(sent.at(-1)?.text, 'That invite link expired or was already used. Ask for a new one.')
  await assert.rejects(channelService.telegramJoin({ botId: 'ag_other00', code: 'x'.repeat(22), person: alex }), /expired/)
})

test('through the webhook, an invite lets a stranger in, strangers get one line back, and only members reach the bot', async () => {
  const invite = await channelService.telegramInvite({ actor, id: channelId })
  const code = /\?start=([\w-]{22})$/.exec(invite.url)?.[1] ?? ''
  const thread = (chat: number) => threadService.placed({ platform: 'telegram', chat_id: String(chat), chat_name: '' })
  await hook('ag_tgclaim1', message(10, 'hello there', 555000111, 'Robin'))
  assert.match(sent.at(-1)?.text ?? '', /only answers people its owner added/)
  assert.equal(await thread(555000111), undefined, 'a stranger never reaches the bot')
  await hook('ag_tgclaim1', message(11, `/start@juniper_test_bot ${code}`, 555000111, 'Robin'))
  assert.ok((await channelService.get({ actor, id: channelId })).allowed.includes('555000111'))
  assert.equal(sent.at(-1)?.text, 'Hi Robin, you\'re in. Ask me anything.')
  assert.equal(await thread(555000111), undefined, 'the invite itself is kept from the bot')
  await hook('ag_tgclaim1', message(12, 'hello there', 555000111, 'Robin'))
  const id = await thread(555000111) ?? ''
  assert.deepEqual((await threadService.messages(id)).map((each) => each.message.metadata), [{ author: 'Robin', ref: '12', to: ['ag_tgclaim1'] }])
  assert.deepEqual(await hook('ag_tgclaim1', message(12, 'hello there', 555000111, 'Robin')), { duplicate: true }, 'Telegram retrying an update saves it once')
  await assert.rejects(inbound.telegram({ botId: 'ag_tgclaim1', headers: { 'x-telegram-bot-api-secret-token': 'wrong' }, body: message(13, 'hi', 555000111, 'Robin') }), { status: 401 })
})

test('codes live in the database, so a restarted runtime shows the same Start link and still honours an invite', async () => {
  const made = await channelService.create({ actor, kind: 'telegram', agentId: 'ag_tgclaim2', botToken: token, open: false, allowed: [] })
  assert.ok(made.qr)
  const stored = await codesOf(made.id)
  assert.deepEqual(stored.map((row) => row.kind), ['claim'])
  assert.ok(stored[0].sealed && !stored[0].sealed.includes(/start=(.+)$/.exec(made.qr ?? '')?.[1] ?? 'x'), 'the claim code is sealed at rest')
  const restarted = await import(`../../../src/plugins/channels/telegram-codes.ts?restart=${Date.now()}`) as typeof import('../../../src/plugins/channels/telegram-codes.ts')
  const again = await restarted.telegramCodes.claim({ channelId: made.id, agentId: 'ag_tgclaim2', account: '@juniper_test_bot' })
  assert.equal(again, made.qr)
  const invite = await channelService.telegramInvite({ actor, id: channelId })
  const code = /\?start=([\w-]{22})$/.exec(invite.url)?.[1] ?? ''
  assert.deepEqual(await restarted.telegramCodes.take({ code, botId: 'ag_tgclaim1', kind: 'invite' }), { channelId })
  assert.equal(await restarted.telegramCodes.take({ code, botId: 'ag_tgclaim1', kind: 'invite' }), undefined)
  await restarted.telegramCodes.stop({ channelId: made.id })
})

test.after(() => { telegram.close() })

test('a linking Discord channel read by id still carries its invite link', async (t) => {
  const real = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (path === '/users/@me') return Response.json({ id: '1', username: 'rover' })
    if (path === '/applications/@me') return Response.json({ id: '1', flags: 1 << 18 })
    return real(url, init)
  })
  const botToken = `${Buffer.from('123456789012345678').toString('base64')}.GhTq2x.${'x'.repeat(27)}`
  const made = await channelService.create({ actor, kind: 'discord', agentId: 'ag_tgclaim2', botToken, allowed: [] })
  assert.equal(made.status, 'linking')
  assert.ok(made.link)
  assert.equal((await channelService.get({ actor, id: made.id })).link, made.link)
})

test('saving a Discord bot\'s channels picks up the name it has in Discord now, and the list names its server and channels', async (t) => {
  const real = globalThis.fetch
  let username = 'moss'
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    if (path === '/users/@me') return Response.json({ id: '1', username })
    if (path === '/applications/@me') return Response.json({ id: '1', flags: 1 << 18 })
    if (path.startsWith('/channels/')) return Response.json({ id: '1', name: 'bots', guild_id: '9' })
    if (path === '/guilds/9') return Response.json({ id: '9', name: 'Acme' })
    return real(url, init)
  })
  const botToken = `${Buffer.from('123456789012345679').toString('base64')}.GhTq2x.${'x'.repeat(27)}`
  const made = await channelService.create({ actor, kind: 'discord', agentId: 'ag_tgclaim3', botToken, allowed: [] })
  assert.equal(made.account, '@moss')
  username = 'database'
  const saved = await channelService.update({ actor, id: made.id, patch: { allowed: ['1234567890123456789'] } })
  assert.equal(saved.account, '@database')
  await until(() => db.selectFrom('channel').select('account').where('id', '=', made.id).executeTakeFirst(), (row) => row?.account === '@database')
  const listed = (await channelService.list({ agentId: 'ag_tgclaim3' })).find((each) => each.id === made.id)
  assert.deepEqual(listed?.names, { '1234567890123456789': 'Acme › #bots' })
})

async function codesOf(channelId: string): Promise<{ kind: string; sealed?: string }[]> {
  const rows = await db.selectFrom('code').select('data').where('kind', '=', 'telegram').execute()
  return rows.map((row) => JSON.parse(row.data) as { channelId: string; kind: string; sealed?: string }).filter((data) => data.channelId === channelId)
}
