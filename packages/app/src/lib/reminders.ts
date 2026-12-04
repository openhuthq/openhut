const EVENING = 20
const MORNING = 9

export type Reminder = { label: string; said: string; at: Date }

export function remindersFrom(now: Date): Reminder[] {
  const at = ({ days, hour }: { days: number; hour: number }) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour)
  const toMonday = (8 - now.getDay()) % 7 || 7
  return [
    ...now.getHours() < EVENING ? [{ label: 'Tonight', said: 'tonight', at: at({ days: 0, hour: EVENING }) }] : [],
    { label: 'Tomorrow', said: 'tomorrow', at: at({ days: 1, hour: MORNING }) },
    ...toMonday > 1 ? [{ label: 'Monday', said: 'on Monday', at: at({ days: toMonday, hour: MORNING }) }] : [],
  ]
}
