const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const DAY = 1440
const MOST_TIMES = 6
const NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

export function clockOf(at: Date): string {
  return at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

// A schedule is kept in the team's time zone and read in yours.
export function scheduleOf({ cron, zone }: { cron: string; zone?: string }): string {
  const [minute = '', hour = '', day = '', month = '', weekday = ''] = cron.trim().toLowerCase().split(/\s+/)
  const minutes = valuesOf({ part: minute, from: 0, to: 59 })
  const theirs = valuesOf({ part: hour, from: 0, to: 23 }).flatMap((each) => minutes.map((past) => each * 60 + past))
  const dates = valuesOf({ part: day, from: 1, to: 31 })
  const days = [...new Set(valuesOf({ part: weekday.replace(/[a-z]{3}/g, (name) => String(NAMES.indexOf(name))), from: 0, to: 7 }).map((each) => each % 7))].sort((a, b) => a - b)
  const [everyDate, everyDay] = [dates.length === 31, days.length === 7]
  if (!theirs.length || !dates.length || !days.length || month !== '*' || (!everyDate && !everyDay)) return 'Repeats'
  const ahead = zone ? minutesAhead(zone) : 0
  const sameDay = theirs.every((each) => each + ahead >= 0 && each + ahead < DAY)
  const moved = (everyDate && everyDay) || sameDay
  const at = moved ? theirs.map((each) => (each + ahead + DAY) % DAY) : theirs
  const city = moved || !zone ? '' : `, ${cityOf(zone)} time`
  const who = whoOf({ days, dates })
  const gap = Number(/^\*\/(\d+)$/.exec(minute)?.[1]) || gapOf({ times: theirs, stepped: hour.includes('/') })
  if (!gap && theirs.length > MOST_TIMES) return 'Repeats'
  if (!gap) return `${who ?? 'Every day'} at ${timesOf(at.sort((a, b) => a - b))}${city}`
  const often = `every ${gap < 60 ? unitOf(gap, 'minute') : unitOf(gap / 60, 'hour')}`
  const said = who ? `${who}, ${often}` : `E${often.slice(1)}`
  if (!hour.startsWith('*')) return `${said} from ${timesOf([at[0]!])} to ${timesOf([at.at(-1)!])}${city}`
  return minutes.length === 1 && minutes[0] ? `${said} at :${String(minutes[0]).padStart(2, '0')}` : said
}

// One cron field as the numbers it means, like 9-17/2 or 1,3,5; empty when it isn't one.
function valuesOf({ part, from, to }: { part: string; from: number; to: number }): number[] {
  const values = part.split(',').flatMap((each) => {
    const [, first, last, step] = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(each) ?? []
    if (!/^[*\d]/.test(each) || step === '0') return [NaN]
    const start = Number(first ?? from)
    const end = Number(last ?? (first && !step ? first : to))
    return start < from || end > to || end < start ? [NaN] : Array.from({ length: Math.floor((end - start) / Number(step ?? 1)) + 1 }, (_, index) => start + index * Number(step ?? 1))
  })
  return values.some(Number.isNaN) ? [] : [...new Set(values)].sort((a, b) => a - b)
}

// The minutes between times that come evenly, when there are too many to name.
function gapOf({ times, stepped }: { times: number[]; stepped: boolean }): number | undefined {
  const gap = times[1]! - times[0]!
  const even = times.every((each, index) => !index || each - times[index - 1]! === gap)
  return (times.length > 3 || (stepped && times.length > 1)) && even && (gap < 60 || gap % 60 === 0) ? gap : undefined
}

const unitOf = (count: number, unit: string): string => count === 1 ? unit : `${count} ${unit}s`

function whoOf({ days, dates }: { days: number[]; dates: number[] }): string | undefined {
  if (dates.length < 31) return `Monthly on the ${listOf(dates.map(ordinal))}`
  if (days.length === 7) return undefined
  if (days.join() === '1,2,3,4,5') return 'Weekdays'
  if (days.length > 3 && days.at(-1)! - days[0]! === days.length - 1) return `${DAYS[days[0]!]!.slice(0, -1)} to ${DAYS[days.at(-1)!]!.slice(0, -1)}`
  return listOf(days.map((each) => DAYS[each]!))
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
