export function dollars(value: number): string {
  return `$${Math.max(0, value).toFixed(2)}`
}
