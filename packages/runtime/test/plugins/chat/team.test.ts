import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jobOf } from '../../../src/server/agents/agent-service.ts'
import { teamPrompt } from '../../../src/plugins/chat/team.ts'

test('an agent without a written job shows Egghead the first sentence of its instructions, one line, at most 120 characters', () => {
  assert.equal(jobOf('# DB Keeper\n\nYou are DB Keeper. You own the migrations.\nMore.'), 'You are DB Keeper.')
  assert.equal(jobOf(`# Long\n${'x'.repeat(300)}`).length, 120)
  assert.equal(jobOf('# Only a title'), '')
  assert.match(teamPrompt([{ name: 'CI Fixer', summary: 'Fixes red CI on main.' }]), /- CI Fixer \(@CI Fixer\): Fixes red CI on main\./)
})
