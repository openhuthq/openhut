const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const DAY = 1440
const NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

export function clockOf(at: Date): string {
  return at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

// A schedule is kept in the team's time zone and read in yours.
export function scheduleOf({ cron, zone }: { cron: string; zone?: string }): string {
  const [minute = '', hour = '', day = '', month = '', weekday = ''] = cron.trim().split(/\s+/)
  const every = (part: string) => /^\*\/(\d+)$/.exec(part)?.[1]
  const daily = day === '*' && month === '*' && weekday === '*'
  if (every(minute) && hour === '*' && daily) return `Every ${Number(every(minute))} minutes`
  if (minute === '0' && every(hour) && daily) return `Every ${Number(every(hour))} hours`
  if (/^\d+$/.test(minute) && hour === '*' && daily) return minute === '0' ? 'Every hour' : `Every hour at :${minute.padStart(2, '0')}`
  if (!/^\d+$/.test(minute) || !/^\d+(,\d+)*$/.test(hour) || month !== '*') return 'Repeats'
  const theirs = hour.split(',').map((each) => Number(each) * 60 + Number(minute))
  const ahead = zone ? minutesAhead(zone) : 0
  const yours = theirs.map((each) => (each + ahead + DAY) % DAY).sort((a, b) => a - b)
  if (daily) return `Every day at ${timesOf(yours)}`
  const sameDay = theirs.every((each) => each + ahead >= 0 && each + ahead < DAY)
  const time = sameDay || !zone ? timesOf(yours) : `${timesOf(theirs)}, ${cityOf(zone)} time`
  const days = weekday.toLowerCase().replace(/[a-z]{3}/g, (name) => String(NAMES.indexOf(name))).replaceAll('7', '0')
  if (day === '*' && days === '1-5') return `Weekdays at ${time}`
  if (day === '*' && /^[0-6](,[0-6])*$/.test(days)) return `${listOf(days.split(',').map((each) => DAYS[Number(each)]))} at ${time}`
  if (/^\d+$/.test(day) && weekday === '*') return `Monthly on the ${ordinal(Number(day))} at ${time}`
  return 'Repeats'
}

export const cityOf = (zone: string): string => (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ')

const timesOf = (minutes: number[]): string => listOf(minutes.map((each) => clockOf(new Date(2000, 0, 1, 0, each))))

function minutesAhead(zone: string): number {
  const now = new Date()
  const wall = (timeZone?: string) => Date.parse(`${now.toLocaleString('sv-SE', { timeZone }).replace(' ', 'T')}Z`)
  return (wall() - wall(zone)) / 60_000
}

export function listOf(items: string[]): string {
  return items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'
  return `${n}${tail}`
}
