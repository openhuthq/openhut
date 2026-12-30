const KNOWN = '(?:p|div|span|center|font|b|strong|i|em|u|s|small|big|mark|kbd|sub|sup|details|summary)'
const TAG = `<${KNOWN}(?: [^<>]*)?>`
const TAGS = new RegExp(`${TAG}(?=[^\\s<][^<]*</)|(?<!\\w)${TAG}(?=[^\\s.,;:!?)"'’”/])|^[ \\t]*${TAG}[ \\t]*(?:\\n|$)|(?<!\\S )</${KNOWN}>`, 'gim')
const SUMMARY = /^\s*(?:<details[^<>]*>\s*)?<summary>(.+?)<\/summary>\s*/i
const LAST = new RegExp(`${TAG}$`, 'i')
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹'

export const HALF_TAG = new RegExp(`</?(?:[a-z]*/?|(?:${KNOWN}|br)(?: [^<>\\n]*)?>?)$`, 'i')

type Node = { type: string; value?: string; children?: Node[]; items?: Node[]; header?: Node[]; rows?: Node[][] }

const isHtml = ({ type }: Node) => type === 'html' || type === 'inlineHtml'

function titled(child: Node): Node[] {
  const [opening, title] = SUMMARY.exec(child.type === 'text' ? child.value ?? '' : '') ?? []
  if (!opening || !title) return [child]
  const rest = child.value!.slice(opening.length)
  return [{ type: 'strong', children: [{ type: 'text', value: title.trim() }] }, ...rest ? [{ type: 'text', value: `\n${rest}` }] : []]
}

// Chats don't draw HTML, so the tags a bot writes around its words would show. A tag it only talks about, like "the <div> tag", stays.
// This runs on Markdown that was read already, so code keeps its tags and a <br> can break a line inside a table cell.
export function withoutTags(node: Node): void {
  if (node.children?.some(isHtml)) node.children = node.children.reduce<Node[]>((joined, child) => {
    const last = joined.at(-1)
    if (!isHtml(child) && child.type !== 'text') return [...joined, child]
    if (last?.type !== 'text') return [...joined, { type: 'text', value: child.value }]
    return [...joined.slice(0, -1), { type: 'text', value: `${last.value}${child.value}` }]
  }, [])
  if (node.children) node.children = node.children.flatMap(titled)
  node.children?.forEach((child, at, all) => {
    if (child.type !== 'text' || !child.value?.includes('<')) return
    const words = child.value.replace(/<br\s*\/?>\n?/gi, '\n').replace(/<sup>([^<]*)<\/sup>/gi, (_, up: string) => /^\d+$/.test(up) ? up.replace(/\d/g, (digit) => RAISED[Number(digit)]!) : `^${up}`).replace(TAGS, '')
    child.value = at < all.length - 1 ? words.replace(LAST, '') : words
  })
  for (const child of [...node.children ?? [], ...node.items ?? [], ...node.header ?? [], ...node.rows?.flat() ?? []]) withoutTags(child)
  if (node.children) node.children = node.children.filter((child) => child.type !== 'paragraph' || !child.children?.every(({ type, value }) => type === 'text' && !value))
}
