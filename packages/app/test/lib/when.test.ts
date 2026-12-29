import { test } from 'node:test'
import assert from 'node:assert/strict'
import { comingUp } from '../../src/lib/when.ts'

test('a routine says how often it runs and when it runs next', () => {
  const now = new Date(2026, 11, 29, 20)
  const next = (day: number) => new Date(2026, 11, day, 9).toISOString()
  const line = (cron: string | null, nextRunAt: string | null) => comingUp({ routine: { cron, nextRunAt }, now })
  assert.equal(line('0 9 * * 1-5', next(30)), 'Weekdays · next tomorrow at 9:00 AM')
  assert.equal(line('0 9 * * 4', next(31)), 'Thursdays · next Thursday at 9:00 AM')
  assert.equal(line(null, next(30)), 'Tomorrow at 9:00 AM')
  assert.equal(line(null, null), 'Done')
})
