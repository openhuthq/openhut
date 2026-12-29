import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scheduleOf } from '../../src/routines/schedule.ts'

test('a schedule reads as a time, and one that has no short name just repeats', () => {
  const said = {
    '*/15 * * * *': 'Every 15 minutes', '0 */2 * * *': 'Every 2 hours', '0 9 * * *': 'Every day at 9:00 AM', '5 9 * * 1-5': 'Weekdays at 9:05 AM',
    '30 14 * * 1,3,5': 'Mondays, Wednesdays and Fridays at 2:30 PM', '0 8 1 * *': 'Monthly on the 1st at 8:00 AM', '0 8 12 * *': 'Monthly on the 12th at 8:00 AM',
    '0 * * * *': 'Every hour', '5 * * * *': 'Every hour at :05', '0 9,17 * * *': 'Every day at 9:00 AM and 5:00 PM', '0 9 * * 7': 'Sundays at 9:00 AM', '0 9 * * mon,wed': 'Mondays and Wednesdays at 9:00 AM',
    '0 9 * * MON-FRI': 'Weekdays at 9:00 AM', '0 8 1 6 *': 'Repeats', '0 9 * * xyz': 'Repeats', x: 'Repeats',
  }
  for (const [cron, words] of Object.entries(said)) assert.equal(scheduleOf({ cron }), words)
})

test('a schedule kept in another time zone reads in yours, unless that moves it to another day', () => {
  process.env.TZ = 'Asia/Amman'
  assert.equal(scheduleOf({ cron: '0 7,8 * * *', zone: 'UTC' }), 'Every day at 10:00 AM and 11:00 AM')
  assert.equal(scheduleOf({ cron: '30 5,22 * * *', zone: 'UTC' }), 'Every day at 1:30 AM and 8:30 AM')
  assert.equal(scheduleOf({ cron: '0 9 * * 1-5', zone: 'UTC' }), 'Weekdays at 12:00 PM')
  assert.equal(scheduleOf({ cron: '0 23 * * 1', zone: 'UTC' }), 'Mondays at 11:00 PM, UTC time')
  assert.equal(scheduleOf({ cron: '0 9 * * 1', zone: 'Asia/Amman' }), 'Mondays at 9:00 AM')
})
