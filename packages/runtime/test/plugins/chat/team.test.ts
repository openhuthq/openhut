import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jobOf } from '../../../src/server/agents/agent-service.ts'
import { teamPrompt } from '../../../src/plugins/chat/team.ts'
import { addPeople } from '../../server/people.ts'

test('an agent without a written job shows the first sentence of its instructions, without "You are <name>", one line, at most 120 characters', () => {
  assert.equal(jobOf({ name: 'DB Keeper', instructions: '# DB Keeper\n\nYou are DB Keeper. You own the migrations. More.' }), 'You own the migrations.')
  assert.equal(jobOf({ name: 'DB Keeper', instructions: 'You are db keeper, the one who owns backups. Also more.' }), 'The one who owns backups.')
  assert.equal(jobOf({ name: 'C++ (CI)', instructions: 'You are C++ (CI). Builds it.' }), 'Builds it.')
  assert.equal(jobOf({ name: 'Ops', instructions: 'Answers engineering questions. Looks things up.' }), 'Answers engineering questions.')
  assert.equal(jobOf({ name: 'Long', instructions: `# Long\n${'x'.repeat(300)}` }).length, 120)
  assert.equal(jobOf({ name: 'Empty', instructions: '# Only a title' }), '')
  assert.equal(jobOf({ name: 'Maple', instructions: '# Maple\n\nYou are Maple. Answer briefly.' }), '', 'the starter instructions say nothing about the job')
  assert.equal(jobOf({ name: 'Birch', instructions: 'You are Birch. Be concise and helpful. Watch the deploys.' }), '', 'nor does a generic style line')
  assert.equal(jobOf({ name: 'Oak', instructions: 'You are Oak. Answer billing questions from customers.' }), 'Answer billing questions from customers.')
  assert.match(teamPrompt([{ name: 'CI Fixer', summary: 'Fixes red CI on main.' }]), /- CI Fixer: Fixes red CI on main\./)
  assert.doesNotMatch(teamPrompt([{ name: 'CI Fixer', summary: 'x' }]), /[Tt]ag/)
})

test('only Hut gets a team list, naming the shared agents only, never a private one, and never itself', async () => {
  const { db, migrate } = await import('../../../src/server/platform/db.ts')
  const { seal } = await import('../../../src/server/platform/secrets.ts')
  const { apply } = await import('../../../src/server/agents/apply.ts')
  const { team } = await import('../../../src/plugins/chat/team.ts')
  apply.use(async () => undefined)
  await migrate()
  await addPeople({ id: 'usr_teamown', email: 'team@example.com', role: 'owner', removed_at: null })
  const agents = [['ag_teamshrd', 'CI Fixer', true], ['ag_teamprvt', 'Secret Diary', false], ['ag_teamaskr', 'Helper', false], ['ag_teamegg', 'Egghead', true]] as const
  for (const [index, [id, name, shared]] of agents.entries()) {
    await db.insertInto('agent').values({ id, name, owner_id: 'usr_teamown', shared, summary: `${name} job.`, profile: id === 'ag_teamegg' ? 'egghead' : null, instructions: '#', model: 'sonnet', net: 150 + index, channel_key: seal('k'.repeat(48)) }).execute()
  }
  await team.load()
  const egg = team.prompt('ag_teamegg')
  assert.match(egg, /- CI Fixer: CI Fixer job\./)
  assert.doesNotMatch(egg, /Secret Diary|Helper|Egghead:/)
  assert.equal(team.prompt('ag_teamshrd'), '')
  assert.equal(team.prompt('ag_teamaskr'), '')
  await db.updateTable('agent').set({ shared: false }).where('id', '=', 'ag_teamshrd').execute()
  await team.load()
  assert.match(team.prompt('ag_teamegg'), /call list_agents/)
  assert.doesNotMatch(team.prompt('ag_teamegg'), /No other/)
})

test('list_agents shows Hut every agent the person asking can use, personal ones too; with nobody asking, shared ones only', async () => {
  const { mock } = await import('node:test')
  const { db, migrate } = await import('../../../src/server/platform/db.ts')
  const { seal } = await import('../../../src/server/platform/secrets.ts')
  const { threadService } = await import('../../../src/server/threads/thread-service.ts')
  const { listAgents } = await import('../../../src/plugins/hut/ask.ts')
  await migrate()
  await addPeople([{ id: 'usr_lsta', email: 'lsta@example.com', role: 'member', removed_at: null }, { id: 'usr_lstb', email: 'lstb@example.com', role: 'member', removed_at: null }])
  const agents = [['ag_lsthut', 'Hut', 'usr_lsta', true], ['ag_lstshr', 'Shared One', 'usr_lstb', true], ['ag_lstmine', 'Mine', 'usr_lsta', false], ['ag_lstbs', 'Bs Diary', 'usr_lstb', false]] as const
  for (const [index, [id, name, owner_id, shared]] of agents.entries()) {
    await db.insertInto('agent').values({ id, name, owner_id, shared, summary: `${name} job.`, profile: id === 'ag_lsthut' ? 'egghead' : null, instructions: `You are ${name}.`, model: 'sonnet', net: 170 + index, channel_key: seal('k'.repeat(48)) }).execute()
  }
  await db.insertInto('routine').values({ id: 'rt_lstmine', agent_id: 'ag_lstmine', name: 'Morning digest', origin: '{}', plan: 'Sum up the night.', cron: '0 9 * * *' }).execute()
  const run = () => listAgents.run({}, { agent: { id: 'ag_lsthut', owner_id: 'usr_lsta', net: 170 }, origin: {} } as never) as Promise<string>
  const turnOf = mock.method(threadService, 'turnOf', () => ({ threadId: 'th_x' }))
  assert.match(await run(), /Shared One/)
  assert.doesNotMatch(await run(), /Mine|Bs Diary|"Hut"/)
  turnOf.mock.mockImplementation(() => ({ threadId: 'th_x', asker: 'usr_lsta' }))
  const forA = await run()
  assert.match(forA, /"name": "Mine"[\s\S]*"place": "personal"[\s\S]*"instructions": "You are Mine\."/)
  assert.match(forA, /"id": "rt_lstmine",\s*"name": "Morning digest",\s*"when": "0 9 \* \* \*",\s*"plan": "Sum up the night\."/)
  assert.match(forA, /Shared One/)
  assert.doesNotMatch(forA, /Bs Diary/)
  turnOf.mock.restore()
})
