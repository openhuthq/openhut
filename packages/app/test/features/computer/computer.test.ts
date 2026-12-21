import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isFatalScreenClose, screenStateOf } from '../../../src/features/computer/live.ts'

test('fatal screen close codes halt retries while transient codes keep retrying, and screenStateOf maps states accurately', () => {
  for (const code of [4401, 4402, 4403, 4404, 4409]) assert.equal(isFatalScreenClose(code), true, `expected ${code} to be fatal`)
  for (const code of [1000, 1006, 1013, 4500, 4502, 4503, 4504]) assert.equal(isFatalScreenClose(code), false, `expected ${code} to be transient`)

  assert.equal(screenStateOf({ up: true, failed: true, fatal: { code: 4409, reason: 'off' }, asleep: true, slow: true }), 'live')
  assert.equal(screenStateOf({ up: false, failed: false, fatal: { code: 4409, reason: 'off' }, asleep: false, slow: false }), 'fail')
  assert.equal(screenStateOf({ up: false, failed: true, asleep: false, slow: false }), 'fail')
  assert.equal(screenStateOf({ up: false, failed: false, asleep: true, slow: false }), 'wake')
  assert.equal(screenStateOf({ up: false, failed: false, asleep: false, slow: true }), 'wake')
  assert.equal(screenStateOf({ up: false, failed: false, asleep: false, slow: false }), 'load')
})
