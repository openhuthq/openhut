import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { channelService } from '../../src/plugins/channels/channel-service.ts'
import { chat } from '../../src/plugins/chat/flush.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { seal } from '../../src/server/platform/secrets.ts'
import { artifactService } from '../../src/plugins/artifacts/service.ts'
import { agentTools, type ToolCall } from '../helpers/agent-tools.ts'
import { addPeople } from '../server/people.ts'

await migrate()
await addPeople({ id: 'usr_mcpowner', email: 'mcp@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_mcphermy', name: 'Hermy', owner_id: 'usr_mcpowner', instructions: '#', model: 'sonnet', net: 182, channel_key: seal('k'.repeat(48)) }).execute()
mock.method(channelService, 'postTargets', async () => [
  { channel: 'ch_mcpdisc', chat: '111', place: '#alerts', target: 'discord:111' },
  { channel: 'ch_mcpslak', chat: 'C0X', place: '#ops', target: 'slack:C0X' },
])
const sent = mock.method(chat, 'send', async () => 'msg_1')
const textOf = (result: ToolCall) => result.content[0]!.text

test('an agent gets the four generic tools, and post_message runs through call_tool on any platform', async () => {
  const client = await agentTools('ag_mcphermy')
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), ['call_tool', 'describe_tool', 'list_tools', 'read_skill'])
  assert.match(textOf(await client.callTool({ name: 'read_skill', arguments: { name: 'openhut-post' } })), /### post_message/)
  assert.equal(textOf(await client.callTool({ name: 'post_message', arguments: { place: '#alerts', message: 'DB down' } })), 'Posted in #alerts.')
  assert.equal(textOf(await client.callTool({ name: 'post_message', arguments: { place: '#ops', message: 'hi' } })), 'Posted in #ops.')
  assert.deepEqual(sent.mock.calls.map((call) => call.arguments[0]), [
    { agentId: 'ag_mcphermy', place: { platform: 'discord', chat_id: '111', chat_name: '#alerts' }, text: 'DB down' },
    { agentId: 'ag_mcphermy', place: { platform: 'slack', chat_id: 'C0X', chat_name: '#ops' }, text: 'hi' },
  ])
})

test('an agent that publishes a page gets the card on the reply in the app thread it came from', async () => {
  const since = new Date(Date.now() - 1000)
  const client = await agentTools('ag_mcphermy')
  assert.match(textOf(await client.callTool({ name: 'publish_artifact', arguments: { title: 'Plan', files: [{ path: 'index.html', text: '<h1>Plan</h1>' }], origin: { platform: 'api_server', chat_id: 'th_mcpcard' } } })), /Published "Plan"/)
  assert.equal(artifactService.card({ agentId: 'ag_mcphermy', threadId: 'th_mcpcard', since })?.data.title, 'Plan')
})
