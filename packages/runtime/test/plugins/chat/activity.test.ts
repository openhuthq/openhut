import { test } from 'node:test'
import assert from 'node:assert/strict'
import '../../../src/plugins/chat/index.ts'
import { activity } from '../../../src/plugins/chat/activity.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople({ id: 'usr_actown01', email: 'act@example.com', role: 'owner', removed_at: null })
const agents = [['ag_actchief', 'Chief', false], ['ag_actcifix', 'CI Fixer', true], ['ag_actdiary', 'Diary', false]] as const
for (const [index, [id, name, shared]] of agents.entries()) {
  await db.insertInto('agent').values({ id, name, owner_id: 'usr_actown01', shared, instructions: '#', model: 'sonnet', net: 170 + index, channel_key: seal('k'.repeat(48)) }).execute()
}
const hours = (n: number) => new Date(Date.now() - n * 3_600_000)
await db.insertInto('post').values([
  { agent_id: 'ag_actcifix', platform: 'discord', chat_id: '1', place: '#agents', text: 'Main is red: Chat Evals.', incident: 'Chat Evals on main', created_at: hours(2) },
  { agent_id: 'ag_actcifix', platform: 'discord', chat_id: '1', place: '#agents', text: 'Old news.', created_at: hours(30) },
  { agent_id: 'ag_actdiary', platform: 'discord', chat_id: '1', place: '#private', text: 'Dear diary.', created_at: hours(1) },
]).execute()
await db.insertInto('task').values({ id: 'tk_actfix01', agent_id: 'ag_actcifix', title: 'Fix Chat Evals', state: 'done', origin_label: 'Discord' }).execute()
await db.insertInto('task_activity').values({ id: 'ta_actfix01', task_id: 'tk_actfix01', kind: 'state', by_kind: 'agent', by_id: 'ag_actcifix', by_name: 'CI Fixer', state: 'done', created_at: hours(1) }).execute()
const threadId = await threadService.open({ agentId: 'ag_actcifix', title: 'Nightly check', origin: { platform: 'routine', label: 'Nightly check' } })
await db.insertInto('inbox_source').values({ id: 'rt_actnight', agent_id: 'ag_actcifix', kind: 'schedule', name: 'Nightly check', plan: 'Check main.', cron: '0 3 * * *', origin: JSON.stringify({ platform: 'api_server', chat_id: threadId }) }).execute()
const wake = threadService.inboundId({ threadId, at: hours(3), ref: 'ru_1' })
await threadService.add({ threadId, messages: [{ id: wake, role: 'user', parts: [{ type: 'text', text: 'Routine rt_actnight: time.' }], metadata: { routine: 'rt_actnight', to: ['ag_actcifix'] } }] })
await threadService.closing({ threadId, agentId: 'ag_actcifix', answered: wake, text: 'Main was green all night.' })

test('team_activity lists what the team\'s shared agents did in the last 24 hours, newest first, never a private agent\'s', async () => {
  const text = await activity({ agentId: 'ag_actchief' })
  const lines = text.split('\n')
  assert.match(lines[0], /^Since .+, newest first\.$/)
  assert.match(lines[1], /CI Fixer ran routine "Nightly check": Main was green all night\.$/)
  assert.match(lines[2], /CI Fixer's task "Fix Chat Evals": moved to done, by CI Fixer$/)
  assert.match(lines[3], /CI Fixer posted in #agents \(incident "Chat Evals on main"\): Main is red: Chat Evals\.$/)
  assert.equal(lines.length, 4)
  assert.doesNotMatch(text, /Old news|Dear diary/)
  assert.match(await activity({ agentId: 'ag_actchief', since: hours(48).toISOString() }), /Old news/)
})

test('team_activity can show one agent, and says so when there is nothing or no such agent', async () => {
  assert.match(await activity({ agentId: 'ag_actdiary', name: 'diary' }), /Dear diary/)
  assert.match(await activity({ agentId: 'ag_actchief', name: 'Chief' }), /\nNothing happened\.$/)
  await assert.rejects(activity({ agentId: 'ag_actchief', name: 'Diary' }), /no agent named Diary on your team\. Pick one of: CI Fixer, Chief\./)
  await assert.rejects(activity({ agentId: 'ag_actchief', since: 'yesterday' }), /isn't a time/)
})
