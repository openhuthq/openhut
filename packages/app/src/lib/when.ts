import type { Routine } from '@openhut/common/routines/routine.ts'
import { clockOf, scheduleOf } from '@openhut/common/routines/schedule.ts'

const DAY_MS = 86_400_000

export function dayOf({ at, now }: { at: Date; now: Date }): string {
  const days = Math.round((startOf(at) - startOf(now)) / DAY_MS)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days > 1 && days < 7) return at.toLocaleDateString('en-US', { weekday: 'long' })
  return dateOf(at, now)
}

export function nextOf({ at, now }: { at: Date; now: Date }): string {
  return `${dayOf({ at, now })} at ${clockOf(at)}`
}

export function comingUp({ routine: { cron, zone, nextRunAt }, now }: { routine: Pick<Routine, 'cron' | 'zone' | 'nextRunAt'>; now: Date }): string {
  if (!nextRunAt) return 'Done'
  const next = nextOf({ at: new Date(nextRunAt), now })
  return cron ? `${scheduleOf({ cron, zone }).replace(/ (at|from) .*/, '')} · next ${next.replace(/^T(?=o)/, 't')}` : next
}

export function dateOf(at: Date, now = new Date()): string {
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...at.getFullYear() !== now.getFullYear() && { year: 'numeric' } })
}

export function onceOf(at: Date): string {
  return `${at.toLocaleDateString('en-US', { weekday: 'long' })}, ${dateOf(at)} at ${clockOf(at)}`
}

function startOf(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}
