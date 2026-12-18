import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEADS } from '@openhut/common/brand/avatars.js'
import { suggestedAgentName } from '../../../src/features/agents/form.ts'

test('a blank agent takes its suggested name from the selected avatar', () => {
  for (const { id, name } of HEADS) assert.equal(suggestedAgentName(id, []), name)
})

test('suggest the first free number when an avatar name is in use', () => {
  const agents = [' mimo ', 'MIMO 2', 'Mimo 4', 'Hut'].map((name) => ({ name }))
  assert.equal(suggestedAgentName('mimo', agents), 'Mimo 3')
  assert.equal(suggestedAgentName('hut', agents), 'Hut 2')
  assert.equal(suggestedAgentName('pip', agents), 'Pip')
})
