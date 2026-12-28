import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answersInMain } from '../../../src/db/migrations/004-answers-in-main.ts'
import { db, migrate, query } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
const OWNER = { id: 'usr_tellown', email: 'tell@example.com', role: 'owner' as const }
await addPeople({ id: OWNER.id, email: OWNER.email, role: OWNER.role, removed_at: null })
const [BOT, OTHER] = ['ag_tellmain', 'ag_tellothr']
for (const [n, id] of [BOT, OTHER].entries()) await db.insertInto('agent').values({ id, name: `Bot ${n}`, owner_id: OWNER.id, instructions: '#', model: 'sonnet', net: 90 + n, channel_key: seal('t'.repeat(48)), awake: true }).execute()

const HOUR = 60 * 60_000
const save = async ({ hoursAgo, thread, role, text, metadata = {} }: { hoursAgo: number; thread: string; role: string; text: string; metadata?: Record<string, unknown> }) => {
  const at = new Date(Date.now() - hoursAgo * HOUR)
  const id = threadService.inboundId({ threadId: thread, at, ref: text.replace(/\W/g, '') })
  await db.insertInto('message').values({ id, thread_id: thread, created_at: at, body: JSON.stringify({ id, role, parts: [{ type: 'text', text }], metadata }) }).execute()
  return { id, at }
}
const task = async ({ id, hoursAgo, answer, agentId, state = 'working', archived = false }: { id: string; hoursAgo: number; answer: string; agentId?: string; state?: 'working' | 'needs_you'; archived?: boolean }) => {
  const root = await save({ hoursAgo: hoursAgo + 1, thread: BOT, role: 'user', text: `Ask ${id}`, metadata: { author: OWNER.email, to: [], overheard: true } })
  await db.insertInto('thread').values({ id, agent_id: BOT, title: id, root_id: root.id, origin: '{"platform":"app","label":"OpenHut"}', progress_state: state, archived_at: archived ? new Date() : null }).execute()
  return save({ hoursAgo, thread: id, role: 'assistant', text: answer, metadata: { ...agentId && { agentId }, answered: 'x', personId: OWNER.id } })
}
const inMain = async () => (await db.selectFrom('message').select(['id', 'body', 'created_at']).where('thread_id', '=', BOT).orderBy('id').execute())
  .map((row) => ({ id: row.id, at: new Date(row.created_at).getTime(), ...JSON.parse(row.body) as { role: string; parts: { text: string }[]; metadata: Record<string, unknown> } })).filter((each) => each.role === 'assistant')

test('answers that never reached the main chat are copied there once, as old messages, and settled work stops reading as open', async () => {
  const missing = await task({ id: 'th_tellmiss', hoursAgo: 48, answer: 'Main is green.', agentId: OTHER, archived: true })
  await task({ id: 'th_tellsaid', hoursAgo: 30, answer: 'The report is ready.', state: 'needs_you' })
  await save({ hoursAgo: 29, thread: BOT, role: 'assistant', text: 'The report is ready.' })
  await task({ id: 'th_tellold', hoursAgo: 24 * 9, answer: 'Long gone.' })
  await task({ id: 'th_tellgone', hoursAgo: 40, answer: 'From a deleted bot.', agentId: 'ag_deleted', archived: true })
  await save({ hoursAgo: 26, thread: BOT, role: 'assistant', text: 'Done.' })
  for (const [n, id] of ['th_telltwo1', 'th_telltwo2'].entries()) await task({ id, hoursAgo: 20 - 5 * n, answer: 'Done.', state: 'needs_you' })
  for (const [id, parent] of [['th_tellrun1', 'th_tellmiss'], ['th_tellrun2', 'th_tellsaid']] as const) {
    await db.insertInto('thread').values({ id, agent_id: BOT, key: `run:${parent}:${id}`, title: id, origin: '{"platform":"app","label":"OpenHut"}', progress_state: 'blocked' }).execute()
    await db.insertInto('delegation').values({ thread_id: id, parent_id: parent, lead_id: BOT, coder: 'codex', status: 'paused' }).execute()
  }
  await query('alter table thread_member add column archived_at timestamptz, add column joined_at timestamptz')
  await query('insert into thread_member (thread_id, email, archived_at) values ($1, $2, now())', ['th_tellold', OWNER.email])

  await answersInMain.run()
  const once = await inMain()
  assert.deepEqual(once.map((each) => each.parts[0]?.text), ['Main is green.', 'The report is ready.', 'Done.', 'Done.', 'Done.'], 'the same words from other work do not count as told')
  assert.deepEqual([once[0]?.id, once[0]?.at, once[0]?.metadata.agentId, once[0]?.metadata.taskId], [`${missing.id}-main`, missing.at.getTime(), OTHER, 'th_tellmiss'])
  await answersInMain.run()
  assert.deepEqual(await inMain(), once)

  threadService.reread()
  assert.deepEqual((await threadService.outstanding(BOT)).agents, [], 'no bot is woken')
  await db.deleteFrom('message').where('id', 'in', [once[1]!.id, once[2]!.id]).execute()
  threadService.reread()
  assert.equal((await threadService.view({ actor: OWNER, id: BOT })).status, null, 'the copies are not new answers')
  const states = await db.selectFrom('thread').select(['id', 'progress_state']).where('agent_id', '=', BOT).orderBy('id').execute()
  assert.deepEqual(states.map((each) => [each.id, each.progress_state]), [['th_tellgone', 'done'], ['th_tellmiss', 'done'], ['th_tellold', 'done'], ['th_tellrun1', 'done'], ['th_tellrun2', 'blocked'], ['th_tellsaid', 'needs_you'], ['th_telltwo1', 'needs_you'], ['th_telltwo2', 'needs_you']])
  const { rows } = await query<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'public'
    and column_name in ('snoozed_until', 'joined_at', 'owner', 'settled_at', 'auto_archive_days') and table_name in ('thread_member', 'thread', 'delegation', 'agent')`)
  assert.deepEqual(rows, [])
})
