import { test } from 'node:test'
import assert from 'node:assert/strict'
import { remindersFrom } from '../../src/lib/reminders.ts'

const labels = (now: Date) => remindersFrom(now).map((each) => each.label)

test('reminders are always in the future and never name the same morning twice', () => {
  assert.deepEqual(labels(new Date(2026, 11, 2, 10)), ['Tonight', 'Tomorrow', 'Monday'])
  assert.deepEqual(labels(new Date(2026, 11, 2, 21)), ['Tomorrow', 'Monday'])
  assert.deepEqual(labels(new Date(2026, 11, 6, 10)), ['Tonight', 'Tomorrow'])
  const monday = remindersFrom(new Date(2026, 11, 7, 10)).at(-1)
  assert.deepEqual(monday?.at, new Date(2026, 11, 14, 9))
})
