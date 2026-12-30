// A saved message's id carries when it was sent. Anything else isn't saved yet.
export const sentAt = (id: string): number => id.startsWith('msg_') ? parseInt(id.slice(4, 13), 36) : Infinity

export function dayStarts({ ids, now }: { ids: string[]; now: number }): Map<number, string> {
  // The part of a reply above a message sent while it was written has the reply's id after a number.
  const days = ids.map((id) => new Date(Math.min(sentAt(id.replace(/^\d+-/, '')), now)))
  return new Map(days.flatMap((day, at) => day.toDateString() === days[at - 1]?.toDateString() ? [] : [[at, labelOf({ day, now })] as const]))
}

function labelOf({ day, now }: { day: Date; now: number }): string {
  const ago = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86_400_000)
  if (ago < 2) return ago < 1 ? 'Today' : 'Yesterday'
  return day.toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' })
}
