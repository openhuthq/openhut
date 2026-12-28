import { botTools, type ToolCall } from '../../helpers/bot-tools.ts'
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { inboxService } from '../../../src/plugins/inbox/inbox-service.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_rtgowner', email: 'rtg@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_rtgagent', name: 'Dev', owner_id: 'usr_rtgowner', instructions: '#', model: 'claude:sonnet', net: 71, channel_key: seal('k'.repeat(48)), awake: true }).execute()
await db.insertInto('channel').values({ id: 'ch_rtgteleg', agent_id: 'ag_rtgagent', kind: 'telegram', status: 'connected', account: '@dev_bot', owner_address: '15550002222', open: true, allowed: '', secrets: '' }).execute()

mock.method(chat, 'flush', async () => {})
const origin = { platform: 'telegram', chat_id: '15550002222', chat_type: 'dm', chat_name: 'Mo', user_id: '15550002222' }

const mcp = () => botTools('ag_rtgagent')

const textOf = (result: ToolCall) => (result.content as { text: string }[])[0].text

test('the openhut-inbox skill names routine and webhook, and origin is not in the schema describe_tool gives', async () => {
  const client = await mcp()
  const skill = textOf(await client.callTool({ name: 'read_skill', arguments: { name: 'openhut-inbox' } }))
  for (const name of ['routine', 'webhook']) assert.match(skill, new RegExp(`### ${name}\\n`), name)
  const [schedule] = JSON.parse(textOf(await client.callTool({ name: 'describe_tool', arguments: { names: ['routine'] } }))) as { schema: { properties: Record<string, unknown> } }[]
  assert.deepEqual(Object.keys(schedule?.schema.properties ?? {}).sort(), ['at', 'cancel', 'cron', 'description', 'id', 'move_to', 'name', 'plan', 'run', 'until'])
})

test('a routine scheduled over MCP from Telegram runs in Main', async () => {
  const client = await mcp()
  const refused = await client.callTool({ name: 'routine', arguments: { name: 'Remind Mo', plan: 'Board update.', at: new Date(Date.now() + 600_000).toISOString() } })
  assert.equal(refused.isError, true)
  assert.match(textOf(refused), /chat you're in/)
  const scheduled = await client.callTool({ name: 'routine', arguments: { name: 'Remind Mo', plan: 'Board update. Post it in your Telegram.', cron: '0 9 * * 5', origin } })
  assert.match(textOf(scheduled), /Each run reports in your chat/)
  const id = /rt_[a-z0-9]+/.exec(textOf(scheduled))?.[0] ?? ''
  assert.match(textOf(await client.callTool({ name: 'routine', arguments: {} })), new RegExp(`^Times are in \\S+\\.\\n${id} Remind Mo · 0 9 \\* \\* 5 · next `))
  await db.updateTable('routine').set({ next_run_at: new Date(Date.now() - 60_000) }).where('id', '=', id).execute()
  await inboxService.tick()
  const [request] = await threadService.unanswered({ threadId: 'ag_rtgagent', botId: 'ag_rtgagent' })
  assert.match(String(request.message.parts[0].text), /Remind Mo.*Post it in your Telegram/)
  assert.equal(textOf(await client.callTool({ name: 'routine', arguments: { id, cancel: 'Sent' } })), 'Stopped.')
  assert.equal(textOf(await client.callTool({ name: 'routine', arguments: {} })), 'No routines.')
})
