import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { gatewayServer } from '../../src/server/gateway/gateway-server.ts'
import { channelService } from '../../src/server/channels/channel-service.ts'
import { chat } from '../../src/server/chat/index.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { agentToken, seal } from '../../src/server/platform/secrets.ts'

await migrate()
await db.insertInto('person').values({ id: 'usr_mcpowner', email: 'mcp@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values([
  { id: 'ag_mcpclaud', name: 'Claude', owner_id: 'usr_mcpowner', instructions: '#', model: 'sonnet', net: 181, channel_key: seal('k'.repeat(48)), harness: 'claude-code' },
  { id: 'ag_mcphermy', name: 'Hermy', owner_id: 'usr_mcpowner', instructions: '#', model: 'sonnet', net: 182, channel_key: seal('k'.repeat(48)) },
]).execute()
mock.method(channelService, 'postTargets', async () => [
  { channel: 'ch_mcpdisc', chat: '111', place: '#alerts', target: 'discord:111' },
  { channel: 'ch_mcpslak', chat: 'C0X', place: '#ops', target: 'slack:C0X' },
])
const sent = mock.method(chat, 'send', async () => 'msg_1')
const server = gatewayServer.create().listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
test.after(() => server.close())

async function mcp(id: string) {
  const client = new Client({ name: 'agent', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/mcp`), { requestInit: { headers: { authorization: `Agent ${agentToken({ id, epoch: 0 })}` } } }))
  return client
}
const textOf = (result: Awaited<ReturnType<Client['callTool']>>) => (result.content as { text: string }[])[0].text

test('a Claude Code agent gets post_message and team_activity from the gateway; Hermes runs post_message itself', async () => {
  const claude = await mcp('ag_mcpclaud')
  const names = (await claude.listTools()).tools.map((tool) => tool.name)
  assert.ok(names.includes('post_message') && names.includes('team_activity'))
  assert.equal(textOf(await claude.callTool({ name: 'post_message', arguments: { place: '#alerts', message: 'DB down' } })), 'Posted in #alerts.')
  assert.deepEqual(sent.mock.calls[0].arguments[0], { agentId: 'ag_mcpclaud', place: { platform: 'discord', chat_id: '111', chat_name: '#alerts' }, text: 'DB down' })
  const slack = await claude.callTool({ name: 'post_message', arguments: { place: '#ops', message: 'hi' } })
  assert.equal(slack.isError, true)
  assert.match(textOf(slack), /only in Discord channels/)
  await claude.close()
  const hermes = await mcp('ag_mcphermy')
  const hermesNames = (await hermes.listTools()).tools.map((tool) => tool.name)
  assert.ok(hermesNames.includes('team_activity'))
  assert.ok(!hermesNames.includes('post_message'))
  await hermes.close()
})
