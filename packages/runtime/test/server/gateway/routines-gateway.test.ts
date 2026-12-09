import { agentTools, type ToolCall } from '../../helpers/agent-tools.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { routineService } from '../../../src/plugins/inbox/routines.ts'
import { inboxService } from '../../../src/plugins/inbox/inbox-service.ts'
import { appWakes } from '../../plugins/chat/app-wakes.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_rtgowner', email: 'rtg@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_rtgagent', name: 'Dev', owner_id: 'usr_rtgowner', instructions: '#', model: 'claude:sonnet', net: 71, channel_key: seal('k'.repeat(48)), awake: true }).execute()
await db.insertInto('channel').values({ id: 'ch_rtgteleg', agent_id: 'ag_rtgagent', kind: 'telegram', status: 'connected', account: '@dev_bot', owner_address: '15550002222', open: true, allowed: '', secrets: '' }).execute()

const { told } = appWakes()
const origin = { platform: 'telegram', chat_id: '15550002222', chat_type: 'dm', chat_name: 'Mo', user_id: '15550002222' }

const mcp = () => agentTools('ag_rtgagent')

const textOf = (result: ToolCall) => (result.content as { text: string }[])[0].text

test('the openhut-inbox skill names the four routine tools, and origin is not in the schema describe_tool gives', async () => {
  const client = await mcp()
  const skill = textOf(await client.callTool({ name: 'read_skill', arguments: { name: 'openhut-inbox' } }))
  for (const name of ['schedule_routine', 'list_routines', 'run_routine', 'cancel_routine']) assert.match(skill, new RegExp(`### ${name}\\n`), name)
  const [schedule] = JSON.parse(textOf(await client.callTool({ name: 'describe_tool', arguments: { names: ['schedule_routine'] } }))) as { schema: { properties: Record<string, unknown> } }[]
  assert.deepEqual(Object.keys(schedule?.schema.properties ?? {}).sort(), ['at', 'cron', 'name', 'plan', 'replaces', 'until'])
})

test('a routine scheduled over MCP from Telegram runs in its own app thread', async () => {
  const client = await mcp()
  const refused = await client.callTool({ name: 'schedule_routine', arguments: { name: 'Remind Mo', plan: 'Board update.', at: new Date(Date.now() + 600_000).toISOString() } })
  assert.equal(refused.isError, true)
  assert.match(textOf(refused), /chat you're in/)
  const scheduled = await client.callTool({ name: 'schedule_routine', arguments: { name: 'Remind Mo', plan: 'Board update. Post it in your Telegram.', cron: '0 9 * * 5', origin } })
  assert.match(textOf(scheduled), /^Scheduled rt_[a-z0-9]+, next .+\. Each run reaches you in its own thread in the OpenHut app\./)
  const id = /rt_[a-z0-9]+/.exec(textOf(scheduled))?.[0] ?? ''
  assert.match(textOf(await client.callTool({ name: 'list_routines', arguments: {} })), new RegExp(`^Times are in \\S+\\.\\n${id} Remind Mo · 0 9 \\* \\* 5 · next `))
  await db.updateTable('routine').set({ next_run_at: new Date(Date.now() - 60_000) }).where('id', '=', id).execute()
  await inboxService.tick()
  assert.match(told[told.length - 1]?.text ?? '', new RegExp(`^Routine ${id}: time for "Remind Mo"`))
  const last = await routineService.lastRun(await db.selectFrom('routine').selectAll().where('id', '=', id).executeTakeFirstOrThrow())
  assert.equal(last?.status, 'open')
  assert.equal(textOf(await client.callTool({ name: 'cancel_routine', arguments: { id, reason: 'Sent' } })), 'Stopped.')
  assert.equal(textOf(await client.callTool({ name: 'list_routines', arguments: {} })), 'No routines.')
})
