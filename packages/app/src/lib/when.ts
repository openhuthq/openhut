const DAY_MS = 86_400_000

export function timeOf(at: Date): string {
  return `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
}

export function dayOf({ at, now }: { at: Date; now: Date }): string {
  const days = Math.round((startOf(at) - startOf(now)) / DAY_MS)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days > 1 && days < 7) return at.toLocaleDateString('en-US', { weekday: 'long' })
  return dateOf(at, now)
}

export function nextOf({ at, now }: { at: Date; now: Date }): string {
  return `${dayOf({ at, now })} at ${timeOf(at)}`
}

export function dateOf(at: Date, now = new Date()): string {
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...at.getFullYear() !== now.getFullYear() && { year: 'numeric' } })
}

export function onceOf(at: Date): string {
  return `${at.toLocaleDateString('en-US', { weekday: 'long' })}, ${dateOf(at)} at ${timeOf(at)}`
}

function startOf(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}
