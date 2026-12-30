export function matching<T extends { name: string }>({ bots, query }: { bots: T[]; query: string }): T[] {
  const word = query.toLowerCase()
  const starts = (bot: T) => bot.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(word))
  return bots.filter((bot) => bot.name.toLowerCase().includes(word)).sort((a, b) => Number(starts(b)) - Number(starts(a)))
}
