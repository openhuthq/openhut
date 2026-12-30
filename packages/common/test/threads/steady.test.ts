import { test } from 'node:test'
import assert from 'node:assert/strict'
import { steadyFor } from '../../src/threads/steady.ts'

test('a live word stays half a second, and the first one changes at once', () => {
  const now = Date.parse('2026-12-30T12:00:00Z')
  assert.equal(steadyFor({ since: now - 200, now }), 300)
  assert.equal(steadyFor({ since: now - 900, now }), 0)
  assert.equal(steadyFor({ since: 0, now }), 0)
})
