import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { config } from '../../../src/server/platform/config.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { channelService } from '../../../src/plugins/channels/channel-service.ts'
import { addPeople } from '../../server/people.ts'

const slackApi = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, channels: [{ id: 'C0PULSE001', name: 'pulse', is_member: true, num_members: 4 }] }))).listen(0, '127.0.0.1')
await new Promise((resolve) => slackApi.once('listening', resolve))
test.after(() => slackApi.close())
Object.assign(config, { slackApi: `http://127.0.0.1:${(slackApi.address() as AddressInfo).port}` })

await migrate()
await addPeople({ id: 'usr_postowner', email: 'post@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values([
  { id: 'ag_postpulse', name: 'Pulse', owner_id: 'usr_postowner', instructions: '#', model: 'claude:sonnet', net: 81, channel_key: seal('k'.repeat(48)), awake: true },
  { id: 'ag_postother', name: 'Ops', owner_id: 'usr_postowner', instructions: '#', model: 'claude:sonnet', net: 82, channel_key: seal('k'.repeat(48)), awake: true },
]).execute()
await db.insertInto('channel').values([
  { id: 'ch_postslack', agent_id: 'ag_postpulse', kind: 'slack', status: 'connected', account: null, owner_address: '', open: false, allowed: 'C0PULSE001,C0OTHER002', secrets: seal(JSON.stringify({ botToken: 'xoxb-test', signingSecret: 'a'.repeat(32) })) },
  { id: 'ch_posttgram', agent_id: 'ag_postpulse', kind: 'telegram', status: 'connected', account: '@pulse_bot', owner_address: '123456789', open: false, allowed: '987654321', secrets: '' },
  { id: 'ch_postdisco', agent_id: 'ag_postother', kind: 'discord', status: 'connected', account: '@ops', owner_address: '', open: false, allowed: '1234567890123456789', secrets: '' },
]).execute()

test('an agent can post only in the chats its own connected channels answer in', async () => {
  assert.deepEqual(await channelService.postTargets({ agentId: 'ag_postpulse' }), [
    { channel: 'ch_postslack', chat: 'C0PULSE001', place: '#pulse', target: 'slack:C0PULSE001' },
    { channel: 'ch_postslack', chat: 'C0OTHER002', place: 'Slack channel C0OTHER002', target: 'slack:C0OTHER002' },
    { channel: 'ch_posttgram', chat: '123456789', place: 'your Telegram', target: 'telegram:123456789' },
    { channel: 'ch_posttgram', chat: '987654321', place: 'Telegram chat 987654321', target: 'telegram:987654321' },
  ])
})

test('an agent can also post in a Discord channel through a team-shared agent\'s bot, never through a private one', async () => {
  const discord = { channel: 'ch_postdisco', chat: '1234567890123456789', place: 'Discord channel 1234567890123456789', target: 'discord:1234567890123456789' }
  const place = { platform: 'discord', chat_id: '1234567890123456789', chat_name: '' }
  assert.equal(await channelService.carrierOf({ agentId: 'ag_postpulse', place }), undefined)
  await db.updateTable('agent').set({ shared: true }).where('id', '=', 'ag_postother').execute()
  assert.deepEqual((await channelService.postTargets({ agentId: 'ag_postpulse' })).at(-1), { ...discord, via: 'ag_postother' })
  assert.equal(await channelService.carrierOf({ agentId: 'ag_postpulse', place }), 'ag_postother')
  assert.equal(await channelService.carrierOf({ agentId: 'ag_postother', place }), 'ag_postother', 'its own bot first')
  await db.updateTable('agent').set({ shared: false }).where('id', '=', 'ag_postother').execute()
})

test('an open Telegram channel posts only to its owner, and an agent with no channels has nowhere to post', async () => {
  await db.updateTable('channel').set({ open: true }).where('id', '=', 'ch_posttgram').execute()
  assert.equal((await channelService.postTargets({ agentId: 'ag_postpulse' })).some((each) => each.chat === '987654321'), false)
  await db.updateTable('channel').set({ open: false }).where('id', '=', 'ch_posttgram').execute()
  await db.deleteFrom('channel').where('id', '=', 'ch_postdisco').execute()
  assert.deepEqual(await channelService.postTargets({ agentId: 'ag_postother' }), [])
})
