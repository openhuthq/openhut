export function withPending<T extends { id: string }>({ bots, pending }: { bots: T[] | undefined; pending: { id: string; body: Partial<T> }[] }): T[] | undefined {
  if (!bots || !pending.length) return bots
  return bots.map((bot) => pending.reduce((shown, change) => change.id === bot.id ? { ...shown, ...change.body } : shown, bot))
}
