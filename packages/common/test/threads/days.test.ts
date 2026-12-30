import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayStarts } from '../../src/threads/days.ts'

test('a line names the day where it changes, and what is not saved yet belongs to today', () => {
  const now = new Date(2026, 11, 28, 12).getTime()
  const at = (day: number, hour: number) => `msg_${new Date(2026, 11, day, hour).getTime().toString(36).padStart(9, '0')}x`
  const ids = [at(24, 9), at(24, 18), at(27, 23), at(28, 8), 'q1', '']
  assert.deepEqual([...dayStarts({ ids, now })], [[0, 'Thursday, Dec 24'], [2, 'Yesterday'], [3, 'Today']])
  assert.deepEqual([...dayStarts({ ids: ['q1'], now })], [[0, 'Today']])
  assert.deepEqual([...dayStarts({ ids: [at(24, 9), `0-${at(24, 10)}`, at(24, 11)], now })], [[0, 'Thursday, Dec 24']], 'a part of a reply has the day of its reply')
})
