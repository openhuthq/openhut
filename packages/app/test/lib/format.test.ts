import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resetLabel } from '../../src/lib/format.ts'

test('a limit names the day it resets, and says today when it is today', () => {
  const now = new Date(2026, 11, 24, 9, 0)
  assert.equal(resetLabel(new Date(2026, 11, 24, 16, 40).toISOString(), now), 'Resets today, 16:40')
  assert.equal(resetLabel(new Date(2026, 11, 27, 1, 0).toISOString(), now), 'Resets Sunday 27 December, 01:00')
})
