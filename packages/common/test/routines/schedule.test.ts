import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scheduleOf } from '../../src/routines/schedule.ts'

test('a schedule reads as a time, and one that has no short name just repeats', () => {
  const said = {
    '*/15 * * * *': 'Every 15 minutes', '0 */2 * * *': 'Every 2 hours', '0 9 * * *': 'Every day at 9:00 AM', '5 9 * * 1-5': 'Weekdays at 9:05 AM',
    '30 14 * * 1,3,5': 'Mondays, Wednesdays and Fridays at 2:30 PM', '0 8 1 * *': 'Monthly on the 1st at 8:00 AM', '0 8 12 * *': 'Monthly on the 12th at 8:00 AM',
    '0 * * * *': 'Every hour', '5 * * * *': 'Every hour at :05', '0 9,17 * * *': 'Every day at 9:00 AM and 5:00 PM', '0 9 * * 7': 'Sundays at 9:00 AM', '0 9 * * mon,wed': 'Mondays and Wednesdays at 9:00 AM',
    '0 9 * * MON-FRI': 'Weekdays at 9:00 AM',
    '0 9 * * 0-5': 'Sunday to Friday at 9:00 AM', '0 9 * * 0,6': 'Sundays and Saturdays at 9:00 AM', '0 8 1,15 * *': 'Monthly on the 1st and 15th at 8:00 AM', '0 9 * * 5-7': 'Sundays, Fridays and Saturdays at 9:00 AM',
    '*/30 9-17 * * 1-5': 'Weekdays, every 30 minutes from 9:00 AM to 5:30 PM', '0 9-18/3 * * *': 'Every 3 hours from 9:00 AM to 6:00 PM', '0 */1 * * *': 'Every hour', '*/1 * * * *': 'Every minute', '*/45 * * * *': 'Every 45 minutes', '0 */5 * * *': 'Every 5 hours', '1,7,20 1,5,9 * * *': 'Repeats',
    '0,30 9 * * *': 'Every day at 9:00 AM and 9:30 AM', '0 */12 * * *': 'Every 12 hours', '*/15 * * * 6': 'Saturdays, every 15 minutes',
    '0 9 1 * 1': 'Repeats', '0 25 * * *': 'Repeats', '*/0 * * * *': 'Repeats', '0 9 * * 5-1': 'Repeats', '0 8 1 6 *': 'Repeats', '0 9 * * xyz': 'Repeats', x: 'Repeats',
  }
  for (const [cron, words] of Object.entries(said)) assert.equal(scheduleOf({ cron }), words)
})

test('a schedule kept in another time zone reads in yours, unless that moves it to another day', () => {
  process.env.TZ = 'Asia/Amman'
  assert.equal(scheduleOf({ cron: '0 7,8 * * *', zone: 'UTC' }), 'Every day at 10:00 AM and 11:00 AM')
  assert.equal(scheduleOf({ cron: '30 5,22 * * *', zone: 'UTC' }), 'Every day at 1:30 AM and 8:30 AM')
  assert.equal(scheduleOf({ cron: '0 9 * * 1-5', zone: 'UTC' }), 'Weekdays at 12:00 PM')
  assert.equal(scheduleOf({ cron: '0 23 * * 1', zone: 'UTC' }), 'Mondays at 11:00 PM, UTC time')
  assert.equal(scheduleOf({ cron: '0 6-14 * * *', zone: 'UTC' }), 'Every hour from 9:00 AM to 5:00 PM')
  assert.equal(scheduleOf({ cron: '0 12-22 * * 1-5', zone: 'UTC' }), 'Weekdays, every hour from 12:00 PM to 10:00 PM, UTC time')
  assert.equal(scheduleOf({ cron: '0 9 * * 1', zone: 'Asia/Amman' }), 'Mondays at 9:00 AM')
})
