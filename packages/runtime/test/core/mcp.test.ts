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
import { openhutMcp } from '../../src/harnesses/claude-code/index.ts'
import { artifactService } from '../../src/plugins/artifacts/service.ts'
import { throughCallTool } from '../helpers/through-call-tool.ts'
import { addPeople } from '../server/people.ts'

await migrate()
await addPeople({ id: 'usr_mcpowner', email: 'mcp@example.com', role: 'owner', removed_at: null })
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

async function mcp(id: string, headers: Record<string, string> = { authorization: `Agent ${agentToken({ id, epoch: 0 })}` }) {
  const client = throughCallTool(new Client({ name: 'agent', version: '1' }))
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/mcp`), { requestInit: { headers } }))
  return client
}
const textOf = (result: Awaited<ReturnType<Client['callTool']>>) => (result.content as { text: string }[])[0].text

test('Claude Code and Hermes agents get the same four generic tools, and post_message runs through call_tool on any platform', async () => {
  for (const id of ['ag_mcpclaud', 'ag_mcphermy']) {
    const client = await mcp(id)
    assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), ['call_tool', 'describe_tool', 'list_tools', 'read_skill'])
    assert.match(textOf(await client.callTool({ name: 'read_skill', arguments: { name: 'openhut-post' } })), /### post_message/)
    await client.close()
  }
  const claude = await mcp('ag_mcpclaud')
  assert.equal(textOf(await claude.callTool({ name: 'post_message', arguments: { place: '#alerts', message: 'DB down' } })), 'Posted in #alerts.')
  assert.equal(textOf(await claude.callTool({ name: 'post_message', arguments: { place: '#ops', message: 'hi' } })), 'Posted in #ops.')
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]), [
    { agentId: 'ag_mcpclaud', place: { platform: 'discord', chat_id: '111', chat_name: '#alerts' }, text: 'DB down' },
    { agentId: 'ag_mcpclaud', place: { platform: 'slack', chat_id: 'C0X', chat_name: '#ops' }, text: 'hi' },
  ])
  await claude.close()
})

test('a Claude Code agent that publishes a page gets the card on the reply in the chat its adapter named', async () => {
  const since = new Date(Date.now() - 1000)
  const { headers } = openhutMcp({ net: 181, token: agentToken({ id: 'ag_mcpclaud', epoch: 0 }), session: 'th_mcpcard' })
  const claude = await mcp('ag_mcpclaud', Object.fromEntries(headers.map((header) => [header.name, header.value])))
  assert.match(textOf(await claude.callTool({ name: 'publish_artifact', arguments: { title: 'Plan', files: [{ path: 'index.html', text: '<h1>Plan</h1>' }] } })), /Published "Plan"/)
  await claude.close()
  assert.equal(artifactService.card({ agentId: 'ag_mcpclaud', threadId: 'th_mcpcard', since })?.data.title, 'Plan')
})
