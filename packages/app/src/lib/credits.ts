export function dollars(value: number): string {
  if (value > 0 && value < 0.01) return '<$0.01'
  return `$${Math.max(0, value).toFixed(2)}`
}

export function pace({ left, weekUsd }: { left: number; weekUsd: number | null }): string | undefined {
  if (!weekUsd || left <= 0) return undefined
  const days = left / weekUsd * 7
  if (days > 365) return 'Lasts more than a year at this week’s pace.'
  if (days < 1.5) return 'Lasts about a day at this week’s pace.'
  return `Lasts about ${days < 14 ? `${Math.round(days)} days` : `${Math.round(days / 7)} weeks`} at this week’s pace.`
}
