type Node = { type: string; value?: string; href?: string; children?: Node[]; items?: Node[]; header?: Node[]; rows?: Node[][] }

const PLAIN = /(?<![\w.@/+-])(?:www\.[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#][^\s<>"'`]*)?|[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?![\w-]))/gi

export function shortUrl(href: string): string {
  const short = href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
  return short.length > 40 ? `${short.slice(0, 38)}…` : short
}

// The reader of finished messages links only https:// addresses. The live one also links www.example.com and people's email addresses, so those lost their link when a reply ended.
export function linkPlain(node: Node): void {
  if (node.type === 'link') return
  if (node.children) node.children = node.children.flatMap((child) => child.type === 'text' ? linked(child.value ?? '') : [child])
  for (const child of [...node.children ?? [], ...node.items ?? [], ...node.header ?? [], ...node.rows?.flat() ?? []]) linkPlain(child)
}

// The mark that ends a sentence isn't part of the address before it, and neither is a bracket that opened earlier.
function ended(address: string): string {
  let end = address.length
  let extra = address.split(')').length - address.split('(').length
  while (end) {
    const last = address[end - 1]!
    if (!'.,;:!?]*_~'.includes(last) && !(last === ')' && extra-- > 0)) break
    end--
  }
  return address.slice(0, end)
}

function linked(text: string): Node[] {
  const nodes: Node[] = []
  let at = 0
  for (const { 0: written, index } of text.matchAll(PLAIN)) {
    const found = ended(written)
    if (index > at) nodes.push({ type: 'text', value: text.slice(at, index) })
    nodes.push({ type: 'link', href: `${found.includes('@') && !/^www\./i.test(found) ? 'mailto:' : 'https://'}${found}`, children: [{ type: 'text', value: found }] })
    at = index + found.length
  }
  return at ? [...nodes, ...at < text.length ? [{ type: 'text', value: text.slice(at) }] : []] : [{ type: 'text', value: text }]
}
