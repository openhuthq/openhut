import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creditsState, dollars } from '../../src/lib/credits.ts'

const MODEL = 'openrouter:deepseek/deepseek-v4.1-flash'

test('credits run out at zero or when the install was refused, and run low under 50 cents, only on OpenHut models', () => {
  assert.equal(creditsState({ balance: 0, model: MODEL }), 'out')
  assert.equal(creditsState({ balance: undefined, model: MODEL, refused: true }), 'out')
  assert.equal(creditsState({ balance: 3, model: MODEL, refused: true }), 'out')
  assert.equal(creditsState({ balance: 0.4, model: MODEL }), 'low')
  assert.equal(creditsState({ balance: 3, model: MODEL }), undefined)
  assert.equal(creditsState({ balance: undefined, model: MODEL }), undefined)
  assert.equal(creditsState({ balance: 0, model: 'claude:opus', refused: true }), undefined)
  assert.equal(dollars(-1), '$0.00')
})
