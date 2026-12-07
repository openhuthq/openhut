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
  assert.match(teamPrompt([{ name: 'CI Fixer', summary: 'Fixes red CI on main.' }]), /- CI Fixer \(@CI Fixer\): Fixes red CI on main\./)
})

test('every agent\'s team list names the shared agents only, never a private one, and never itself', async () => {
  const { db, migrate } = await import('../../../src/server/platform/db.ts')
  const { seal } = await import('../../../src/server/platform/secrets.ts')
  const { apply } = await import('../../../src/server/agents/apply.ts')
  const { team } = await import('../../../src/plugins/chat/team.ts')
  apply.use(async () => undefined)
  await migrate()
  await addPeople({ id: 'usr_teamown', email: 'team@example.com', role: 'owner', removed_at: null })
  const agents = [['ag_teamshrd', 'CI Fixer', true], ['ag_teamprvt', 'Secret Diary', false], ['ag_teamaskr', 'Helper', false]] as const
  for (const [index, [id, name, shared]] of agents.entries()) {
    await db.insertInto('agent').values({ id, name, owner_id: 'usr_teamown', owner: 'team@example.com', shared, summary: `${name} job.`, instructions: '#', model: 'sonnet', net: 150 + index, channel_key: seal('k'.repeat(48)) }).execute()
  }
  await team.load()
  const helper = team.prompt('ag_teamaskr')
  assert.match(helper, /- CI Fixer \(@CI Fixer\): CI Fixer job\./)
  assert.doesNotMatch(helper, /Secret Diary|Helper \(@/)
  assert.doesNotMatch(team.prompt('ag_teamshrd'), /CI Fixer \(@|Secret Diary/)
  assert.match(team.prompt('ag_teamshrd'), /No other agents yet/)
})
