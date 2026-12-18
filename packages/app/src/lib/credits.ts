export function dollars(value: number): string {
  if (value > 0 && value < 0.01) return '<$0.01'
  return `$${Math.max(0, value).toFixed(2)}`
}
