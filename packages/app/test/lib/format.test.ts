import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenLabel } from '../../src/lib/format.ts'

test('token counts are short, and a missing count says so', () => {
  assert.equal(tokenLabel(1), '1 token')
  assert.equal(tokenLabel(12_400), '12.4K tokens')
  assert.equal(tokenLabel(null), 'Tokens unavailable')
})
