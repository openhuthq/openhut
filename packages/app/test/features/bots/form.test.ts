import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEADS } from '@openhut/common/brand/avatars.js'
import { nameProblem, suggestedBotName } from '../../../src/features/bots/form.ts'

test('a blank bot takes its suggested name from the selected avatar', () => {
  for (const { id, name } of HEADS) assert.equal(suggestedBotName(id, []), name)
})

test('suggest the first free number when an avatar name is in use', () => {
  const bots = [' mimo ', 'MIMO 2', 'Mimo 4', 'Vesper'].map((name) => ({ name }))
  assert.equal(suggestedBotName('mimo', bots), 'Mimo 3')
  assert.equal(suggestedBotName('vesper', bots), 'Vesper 2')
  assert.equal(suggestedBotName('pip', bots), 'Pip')
})

test('a name needs a letter or a number, in any script', () => {
  assert.equal(nameProblem('   '), 'Use at least one letter or number.')
  assert.equal(nameProblem('🎉'), 'Use at least one letter or number.')
  for (const name of ['', 'Kiko', '7', 'مساعد']) assert.equal(nameProblem(name), '')
})
