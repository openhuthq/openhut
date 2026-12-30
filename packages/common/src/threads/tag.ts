export function matching<T extends { name: string }>({ bots, query }: { bots: T[]; query: string }): T[] {
  const word = query.toLowerCase()
  const starts = (bot: T) => bot.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(word))
  return bots.filter((bot) => bot.name.toLowerCase().includes(word)).sort((a, b) => Number(starts(b)) - Number(starts(a)))
}

export function taggedIn({ text, names }: { text: string; names: Map<string, string> }): string[] {
  const lower = text.toLowerCase()
  const found: { id: string; at: number }[] = []
  for (const [id, name] of [...names].sort((a, b) => b[1].length - a[1].length)) {
    const tag = `@${name.toLowerCase()}`
    let at = lower.indexOf(tag)
    while (at >= 0 && (/[\p{L}\p{N}_]/u.test(lower[at + tag.length] ?? '') || /[\p{L}\p{N}_.]/u.test(lower[at - 1] ?? ''))) at = lower.indexOf(tag, at + 1)
    if (at >= 0 && !found.some((each) => each.at <= at && at < each.at + tag.length)) found.push({ id, at })
  }
  return found.sort((a, b) => a.at - b.at).map((each) => each.id)
}

// The teammate a message goes to instead of the chat's own bot.
export function helperIn<T extends { id: string; name: string }>({ text, bots, lead }: { text: string; bots: T[]; lead: string }): T | undefined {
  const [first] = taggedIn({ text, names: new Map(bots.map(({ id, name }) => [id, name])) }).filter((id) => id !== lead)
  return bots.find(({ id }) => id === first)
}
