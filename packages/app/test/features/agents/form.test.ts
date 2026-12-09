import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nameProblem } from '../../../src/features/agents/form.ts'

test('A name may have any letters, digits and punctuation, but no hidden characters', () => {
  assert.equal(nameProblem('Ops-2 v1.0_beta'), '')
  assert.equal(nameProblem('El Nazer (DB)'), '')
  assert.equal(nameProblem('الناظر!'), '')
  assert.equal(nameProblem('Ops\u200b'), 'This name has hidden characters. Retype it to save.')
})
