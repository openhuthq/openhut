const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']

export function scheduleOf(cron: string): string {
  const [minute = '', hour = '', day = '', month = '', weekday = ''] = cron.trim().split(/\s+/)
  const every = (part: string) => /^\*\/(\d+)$/.exec(part)?.[1]
  const daily = day === '*' && month === '*' && weekday === '*'
  if (every(minute) && hour === '*' && daily) return `Every ${Number(every(minute))} minutes`
  if (minute === '0' && every(hour) && daily) return `Every ${Number(every(hour))} hours`
  if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour) || month !== '*') return 'Repeats'
  const time = `${Number(hour)}:${minute.padStart(2, '0')}`
  if (daily) return `Every day at ${time}`
  if (day === '*' && weekday === '1-5') return `Weekdays at ${time}`
  if (day === '*' && /^[0-6](,[0-6])*$/.test(weekday)) return `${listOf(weekday.split(',').map((each) => DAYS[Number(each)]))} at ${time}`
  if (/^\d+$/.test(day) && weekday === '*') return `Monthly on the ${ordinal(Number(day))} at ${time}`
  return 'Repeats'
}

export function listOf(items: string[]): string {
  return items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'
  return `${n}${tail}`
}
