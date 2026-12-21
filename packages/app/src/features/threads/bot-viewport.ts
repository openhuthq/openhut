export type BotPosition = { id: string; top: number; height: number }

export function botAnchor(rows: BotPosition[], next: Set<string>, height: number, preferred?: string) {
  const visible = rows.filter(row => row.top < height && row.top + row.height > 0 && next.has(row.id))
  return visible.find(row => row.id === preferred) ?? visible[0]
}

export function elapsedLabel(started: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - started) / 1000))
  return seconds < 60 ? seconds + 's' : Math.floor(seconds / 60) + 'm'
}
