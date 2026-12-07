import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { post } from '../../../src/plugins/post/index.ts'
import { channelService } from '../../../src/server/channels/channel-service.ts'
import { chat } from '../../../src/server/chat/index.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople({ id: 'usr_postown1', email: 'postown@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_postnote', name: 'Police', owner_id: 'usr_postown1', instructions: '#', model: 'sonnet', net: 96, channel_key: seal('k'.repeat(48)) }).execute()
mock.method(channelService, 'postTargets', async () => [
  { channel: 'ch_postdisc', chat: '111', place: '#alerts', target: 'discord:111' },
  { channel: 'ch_postdisc', chat: '222', place: '#ops', target: 'discord:222' },
  { channel: 'ch_posttele', chat: '123', place: 'your Telegram', target: 'telegram:123' },
])
const sent = mock.method(chat, 'send', async () => 'msg_1')
const run = (input: Record<string, unknown>) => post.tools?.post_message?.run(input as never, { agent: { id: 'ag_postnote' }, origin: {} } as never)

test('post_message posts in the place it names, by name or chat, on Discord and Telegram alike, through the server', async () => {
  const since = new Date(Date.now() - 1000)
  assert.equal(await run({ place: '#Alerts', message: 'DB down' }), 'Posted in #alerts.')
  assert.equal(await run({ place: 'ops', message: 'Fixed' }), 'Posted in #ops.')
  assert.equal(await run({ place: '123', message: 'FYI' }), 'Posted in your Telegram.')
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]), [
    { agentId: 'ag_postnote', place: { platform: 'discord', chat_id: '111', chat_name: '#alerts' }, text: 'DB down' },
    { agentId: 'ag_postnote', place: { platform: 'discord', chat_id: '222', chat_name: '#ops' }, text: 'Fixed' },
    { agentId: 'ag_postnote', place: { platform: 'telegram', chat_id: '123', chat_name: 'your Telegram' }, text: 'FYI' },
  ])
  const after = await post.afterTurn?.({ agentId: 'ag_postnote', since } as never)
  assert.deepEqual(after, { type: 'data-notified', data: [
    { place: { platform: 'discord', chat_id: '111', chat_name: '#alerts' }, text: 'DB down' },
    { place: { platform: 'discord', chat_id: '222', chat_name: '#ops' }, text: 'Fixed' },
    { place: { platform: 'telegram', chat_id: '123', chat_name: 'your Telegram' }, text: 'FYI' },
  ] })
  assert.deepEqual(await run({ place: '#random', message: 'hi' }), { text: 'You can\'t post in #random. Pass place as one of: #alerts, #ops, your Telegram.', isError: true })
})

test('without a place, post_message uses the agent\'s old usual place, else asks for one', async () => {
  assert.deepEqual(await run({ message: 'DB down' }), { text: 'Say where to post with place. Pass place as one of: #alerts, #ops, your Telegram.', isError: true })
  await db.updateTable('agent').set({ notify: JSON.stringify({ default: { platform: 'discord', chat_id: '222', chat_name: '#ops' }, rules: 'Outages only.' }) }).where('id', '=', 'ag_postnote').execute()
  assert.equal(await run({ message: 'DB down again' }), 'Posted in #ops.')
})
