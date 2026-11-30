import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jobOf } from '../../../src/server/agents/agent-service.ts'
import { teamPrompt } from '../../../src/plugins/chat/team.ts'

test('an agent without a written job shows the first sentence of its instructions, without "You are <name>", one line, at most 120 characters', () => {
  assert.equal(jobOf({ name: 'DB Keeper', instructions: '# DB Keeper\n\nYou are DB Keeper. You own the migrations. More.' }), 'You own the migrations.')
  assert.equal(jobOf({ name: 'DB Keeper', instructions: 'You are db keeper, the one who owns backups. Also more.' }), 'The one who owns backups.')
  assert.equal(jobOf({ name: 'C++ (CI)', instructions: 'You are C++ (CI). Builds it.' }), 'Builds it.')
  assert.equal(jobOf({ name: 'Ops', instructions: 'Answers engineering questions. Looks things up.' }), 'Answers engineering questions.')
  assert.equal(jobOf({ name: 'Long', instructions: `# Long\n${'x'.repeat(300)}` }).length, 120)
  assert.equal(jobOf({ name: 'Empty', instructions: '# Only a title' }), '')
  assert.match(teamPrompt([{ name: 'CI Fixer', summary: 'Fixes red CI on main.' }]), /- CI Fixer \(@CI Fixer\): Fixes red CI on main\./)
})
