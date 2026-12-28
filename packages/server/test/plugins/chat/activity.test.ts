import { test } from 'node:test'
import assert from 'node:assert/strict'
import '../../../src/plugins/chat/index.ts'
import { activity } from '../../../src/plugins/chat/activity.ts'
import { main } from '../../../src/plugins/inbox/main.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople({ id: 'usr_actown01', email: 'act@example.com', role: 'owner', removed_at: null })
const bots = [['ag_actchief', 'Chief', false], ['ag_actcifix', 'CI Fixer', true], ['ag_actdiary', 'Diary', false]] as const
for (const [index, [id, name, shared]] of bots.entries()) {
  await db.insertInto('agent').values({ id, name, owner_id: 'usr_actown01', shared, instructions: '#', model: 'sonnet', net: 170 + index, channel_key: seal('k'.repeat(48)) }).execute()
}
const hours = (n: number) => new Date(Date.now() - n * 3_600_000)
await db.insertInto('post').values([
  { agent_id: 'ag_actcifix', platform: 'discord', chat_id: '1', place: '#agents', text: 'Main is red: Chat Evals.', incident: 'Chat Evals on main', created_at: hours(2) },
  { agent_id: 'ag_actcifix', platform: 'discord', chat_id: '1', place: '#agents', text: 'Old news.', created_at: hours(30) },
  { agent_id: 'ag_actdiary', platform: 'discord', chat_id: '1', place: '#private', text: 'Dear diary.', created_at: hours(1) },
]).execute()
await db.insertInto('thread').values({ id: 'th_actfix01', agent_id: 'ag_actcifix', title: 'Fix Chat Evals', origin: '{}', progress_state: 'done', progress_at: hours(1) }).execute()
const threadId = await threadService.open({ botId: 'ag_actcifix', title: 'Nightly check', origin: { platform: 'routine', label: 'Nightly check' } })
await db.insertInto('routine').values({ id: 'rt_actnight', agent_id: 'ag_actcifix', name: 'Nightly check', plan: 'Check main.', cron: '0 3 * * *', origin: JSON.stringify({ platform: 'api_server', chat_id: threadId }) }).execute()
const wake = threadService.inboundId({ threadId, at: hours(3), ref: 'ru_1' })
await threadService.add({ threadId, messages: [{ id: wake, role: 'user', parts: [{ type: 'text', text: 'Routine rt_actnight: time.' }], metadata: { routine: 'rt_actnight', to: ['ag_actcifix'] } }] })
await threadService.add({ threadId, messages: [{ id: threadService.newMessageId(), role: 'assistant', parts: [{ type: 'text', text: 'Main was green all night.' }], metadata: { answered: wake } }] })

test('team_activity lists what the team\'s shared bots did in the last 24 hours, newest first, never a private bot\'s', async () => {
  const text = await activity({ botId: 'ag_actchief' })
  const lines = text.split('\n')
  assert.match(lines[0], /^Since .+, newest first\.$/)
  assert.match(lines[1], /CI Fixer ran routine "Nightly check": Main was green all night\.$/)
  assert.match(lines[2], /CI Fixer's thread th_actfix01 "Fix Chat Evals": Done$/)
  assert.match(lines[3], /CI Fixer posted in #agents \(incident "Chat Evals on main"\): Main is red: Chat Evals\.$/)
  assert.equal(lines.length, 4)
  assert.doesNotMatch(text, /Old news|Dear diary/)
  assert.match(await activity({ botId: 'ag_actchief', since: hours(48).toISOString() }), /Old news/)
})

test('team_activity can show one bot, and says so when there is nothing or no such bot', async () => {
  assert.match(await activity({ botId: 'ag_actdiary', name: 'diary' }), /Dear diary/)
  assert.match(await activity({ botId: 'ag_actchief', name: 'Chief' }), /\nNothing happened\.$/)
  await assert.rejects(activity({ botId: 'ag_actchief', name: 'Diary' }), /no bot named Diary on your team\. Pick one of: CI Fixer, Chief\./)
  await assert.rejects(activity({ botId: 'ag_actchief', since: 'yesterday' }), /isn't a time/)
})

test('team_activity always lists what is still running, however long ago it started, and drops it once it ends', async () => {
  const id = await threadService.openRun({ botId: 'ag_actcifix', parentId: 'ag_actcifix', title: 'Long migration' })
  await db.insertInto('delegation').values({ thread_id: id, parent_id: 'ag_actcifix', lead_id: 'ag_actcifix', coder: 'codex', cwd: '~', flags: '[]', status: 'working', created_at: hours(200) }).execute()
  await main.receive({ kind: 'start', botId: 'ag_actcifix', jobId: 'job_actlong1', at: hours(100), description: 'Copy the backups' })
  const text = await activity({ botId: 'ag_actchief', since: hours(1).toISOString() })
  assert.match(text, /^Running now:\n- CI Fixer: Codex on "Long migration" \(th_\w+\)\. Since .+\.\n- CI Fixer: a command in the background, Copy the backups \(job_actlong1\)\. Since .+\.\n\nSince /)
  await db.updateTable('delegation').set({ status: 'done' }).where('thread_id', '=', id).execute()
  await db.deleteFrom('message').where('thread_id', '=', 'ag_actcifix').execute()
  assert.match(await activity({ botId: 'ag_actchief', since: hours(1).toISOString() }), /^Since /)
})
