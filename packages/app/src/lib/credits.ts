export const LOW_CREDITS = 0.5

export function creditsState({ balance, model, refused = false }: { balance: number | undefined; model: string; refused?: boolean }): 'out' | 'low' | undefined {
  if (!model.startsWith('openrouter:')) return undefined
  if (refused || (balance !== undefined && balance <= 0)) return 'out'
  return balance !== undefined && balance < LOW_CREDITS ? 'low' : undefined
}

export function dollars(value: number): string {
  return `$${Math.max(0, value).toFixed(2)}`
}
