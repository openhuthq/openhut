type Node = { type: string; value?: string; url?: string; href?: string; children?: Node[]; items?: Node[]; header?: Node[]; rows?: Node[][] }

const wordsOf = (node: Node): string => node.value ?? (node.children ?? []).map(wordsOf).join('')
const isText = (node: Node | undefined): node is Node & { value: string } => node?.type === 'text' && node.value !== undefined

function isSource(node: Node | undefined): node is Node {
  if (node?.type !== 'link') return false
  const words = wordsOf(node)
  return /^(?!www\.)[\w-]+(\.[\w-]+)+$/i.test(words) || /^[\w./-]*#\d+$/.test(words) && /^https:\/\/github\.com\//.test(node.href ?? node.url ?? '')
}

// A source is drawn as a chip, which needs no brackets or commas around it: "([#12](https://…), [#14](https://…))".
export function bareSources(node: Node): void {
  node.children?.forEach((opening, at, all) => {
    if (!isText(opening) || !opening.value.endsWith('(') || !isSource(all[at + 1])) return
    let last = at + 1
    while (/^,? $/.test(all[last + 1]?.value ?? '') && isSource(all[last + 2])) last += 2
    const closing = all[last + 1]
    if (!isText(closing) || !closing.value.startsWith(')')) return
    opening.value = opening.value.slice(0, -1)
    for (let gap = at + 2; gap < last; gap += 2) all[gap]!.value = ' '
    closing.value = closing.value.slice(1)
  })
  for (const child of [...node.children ?? [], ...node.items ?? [], ...node.header ?? [], ...node.rows?.flat() ?? []]) bareSources(child)
}
