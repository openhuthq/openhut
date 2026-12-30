import { BARE_PATH, fileInHome, MAX_FILES, MAX_FILE_BYTES, PLAYABLE } from '@openhut/common/threads/thread.ts'

export const RASTER = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MEDIA_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ...PLAYABLE }

export function mediaTypeOf(path: string): string {
  const name = path.split(/[?#]/)[0]!
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return Object.hasOwn(MEDIA_TYPES, ext) ? MEDIA_TYPES[ext]! : ''
}

export const playable = (mediaType: string) => /^(video|audio)\//.test(mediaType)

const MAX_LOOKED_UP = 50
const NAMED_FILE = /`([^`\n]+)`|\]\(([^)\s]+)\)/g

// Only explicit links and quoted files can become players before the final home lookup.
export function hasInlineVideo(text: string): boolean {
  for (const match of text.matchAll(NAMED_FILE)) {
    const path = match[1] ?? match[2]!
    if (mediaTypeOf(path).startsWith('video/') && (homeFile(path) || match[2]?.startsWith('https://'))) return true
  }
  return false
}

type Pasted = Pick<DataTransfer, 'types'> & { items: ArrayLike<Pick<DataTransferItem, 'kind' | 'getAsFile' | 'webkitGetAsEntry'>> }

export function filesIn(data: Pasted): { files: File[]; folders: string[] } {
  if (data.types.includes('text/plain') && data.types.includes('text/html')) return { files: [], folders: [] }
  const files: File[] = []
  const folders: string[] = []
  for (const item of Array.from(data.items)) {
    const file = item.kind === 'file' && item.getAsFile()
    if (!file) continue
    if (item.webkitGetAsEntry()?.isDirectory) folders.push(file.name)
    else files.push(file)
  }
  return { files, folders }
}

export function attachmentBatch<T extends Pick<File, 'name' | 'size'>>({ files, folders = [], taken }: { files: T[]; folders?: string[]; taken: number }) {
  const accepted: T[] = []
  const empty: string[] = []
  const large: string[] = []
  const extra: string[] = []
  for (const file of files) {
    if (!file.size) empty.push(file.name)
    else if (file.size > MAX_FILE_BYTES) large.push(file.name)
    else if (taken + accepted.length >= MAX_FILES) extra.push(file.name)
    else accepted.push(file)
  }
  const problem = [
    folders.length && `Folders can’t be attached. Zip ${folders.join(', ')} first, or add the files inside.`,
    empty.length && `${empty.join(', ')} ${empty.length > 1 ? 'are' : 'is'} empty, so there’s nothing to attach.`,
    large.length && `${large.join(', ')} exceeded the size limit. Choose files up to ${MAX_FILE_BYTES >> 20} MB.`,
    extra.length && `Skipped ${extra.join(', ')}. Attach up to ${MAX_FILES} files per message.`,
  ].filter(Boolean).join(' ')
  return { accepted, problem }
}

// Whether a path a reply names is a file the bot has. Any other path is only words.
export type Shows = (path: string) => boolean

export type MdNode = { type: string; value?: string; url?: string; href?: string; children?: MdNode[]; items?: MdNode[]; loose?: boolean; ordered?: boolean }

export function linkHomeFiles(found: ReadonlySet<string>) {
  return () => (tree: MdNode) => visit({ node: tree, found })
}

export function homeFile(text: string): string | undefined {
  const path = text.trim()
  return !path.includes('\n') && /\.[A-Za-z0-9]{1,10}$/.test(path) && fileInHome(path) !== undefined ? path : undefined
}

// The live reader gives a link's address encoded, like r%C3%A9sum%C3%A9.pdf.
export function linkedFile(href: string): string | undefined {
  try { return homeFile(decodeURI(href)) } catch { return homeFile(href) }
}

// A reply often lists the picture it already showed. The first place a file is named gets its card, and any later one is only words.
// A table keeps its words, because its link is made from them.
export function carriedOnce({ text, shows }: { text: string; shows: Shows }): string {
  const seen = new Set<string>()
  return text.replace(/(```|~~~)[\s\S]*?(?:\1|$(?![\s\S]))|^[ \t]*\|.*$|`([^`\n]+)`|(!?)\[([^\]\n]*)\]\(([^)\s]+)\)/gm, (written: string, _fence, code?: string, picture?: string, label?: string, href?: string) => {
    const path = homeFile(code ?? href ?? '')
    if (!path || !shows(path)) return written
    const inside = fileInHome(path)!
    if (!seen.has(inside)) return seen.add(inside) && written
    if (code) return `\`${inside.slice(inside.lastIndexOf('/') + 1)}\``
    return picture ? '' : label!
  })
}

// Files named mid-sentence show as their name, and their cards move to lines of their own right after the paragraph.
export function fileLines(shows: Shows) {
  return () => (tree: MdNode) => lift({ node: tree, tight: false, shows })
}

// In your own message the files show above the bubble, so inside it they are only names.
export function fileNames() {
  return (tree: MdNode) => rename(tree)
}

function rename(node: MdNode): void {
  node.items?.forEach(rename)
  if (!node.children) return
  node.children = node.children.flatMap((child) => {
    if (fileOf(child)) return wordsOf(child)
    rename(child)
    return child
  })
}

// A link keeps the words it was given. A bare path becomes the file's name.
function wordsOf(node: MdNode): MdNode[] {
  const path = fileOf(node)
  if (!path) return [node]
  if (node.type === 'link' && node.children?.length && node.children[0].value !== path) return node.children
  return [{ type: 'inlineCode', value: path.slice(path.lastIndexOf('/') + 1) }]
}

export function filesNamedIn(text: string): string[] {
  const named = [...text.matchAll(NAMED_FILE)].flatMap((match) => homeFile(match[1] ?? match[2] ?? '') ?? [])
  return [...new Set(named)].slice(0, MAX_LOOKED_UP)
}

function lift({ node, tight, shows }: { node: MdNode; tight: boolean; shows: Shows }): void {
  node.items?.forEach((item) => lift({ node: item, tight: !node.loose, shows }))
  if (!node.children) return
  node.children = node.children.flatMap((child) => {
    if (child.type !== 'paragraph') {
      lift({ node: child, tight: false, shows })
      return child.type === 'list' && !child.ordered ? cardsFirst({ list: child, shows }) : [child]
    }
    const { files, rest } = splitFiles({ node: child, shows })
    if (!files.length || !rest.length) return [child]
    const named = (files.length > 1 ? child.children! : introduced(child.children!)).flatMap((each) => isFile({ node: each, shows }) ? wordsOf(each) : [each])
    const seen = [...new Map(files.map((file) => [fileOf(file), file])).values()]
    if (tight) return [{ ...child, children: [...named, ...seen] }]
    return [{ ...child, children: named }, ...seen.map((file) => ({ type: 'paragraph', children: [file] }))]
  })
}

// "The script is here:" needs no name after it, because the card right below has it.
function introduced(nodes: MdNode[]): MdNode[] {
  const [before, last] = nodes.slice(-2)
  return last.type === 'inlineCode' && before.type === 'text' && /:\s*$/.test(before.value ?? '') ? nodes.slice(0, -1) : nodes
}

const isFile = ({ node, shows }: { node: MdNode; shows: Shows }) => {
  const path = fileOf(node)
  return path !== undefined && shows(path)
}

function splitFiles({ node: { children = [] }, shows }: { node: MdNode; shows: Shows }) {
  return { files: children.filter((node) => isFile({ node, shows })), rest: children.filter((node) => !isFile({ node, shows }) && !(node.type === 'text' && !node.value?.trim())) }
}

// A card needs no bullet. The files that open a list stand alone, and the rest stays a list, so a half-written item changes nothing above it.
function cardsFirst({ list, shows }: { list: MdNode; shows: Shows }): MdNode[] {
  const key = list.items ? 'items' : 'children'
  const items = list[key] ?? []
  const listed = items.findIndex((item) => !isCard({ item, shows }))
  if (listed < 0) return items.flatMap(({ children = [] }) => children)
  return [...items.slice(0, listed).flatMap(({ children = [] }) => children), { ...list, [key]: items.slice(listed) }]
}

function isCard({ item: { children = [] }, shows }: { item: MdNode; shows: Shows }): boolean {
  if (children.length !== 1) return false
  const { files, rest } = splitFiles({ node: children[0]!, shows })
  return files.length > 0 && !rest.length
}

function fileOf(node: MdNode): string | undefined {
  if (node.type === 'inlineCode') return homeFile(node.value ?? '')
  if (node.type === 'link') return homeFile(node.href ?? node.url ?? '')
  return undefined
}

function visit({ node, found }: { node: MdNode; found: ReadonlySet<string> }): void {
  node.items?.forEach((item) => visit({ node: item, found }))
  if (!node.children || node.type === 'link' || node.type === 'linkReference') return
  node.children = node.children.flatMap((child) => {
    if (child.type === 'text' && child.value) return linked({ text: child.value, found })
    visit({ node: child, found })
    return [child]
  })
}

function linked({ text, found }: { text: string; found: ReadonlySet<string> }): MdNode[] {
  const nodes: MdNode[] = []
  let at = 0
  for (const match of text.matchAll(BARE_PATH)) {
    if (!found.has(match[0])) continue
    if (match.index > at) nodes.push({ type: 'text', value: text.slice(at, match.index) })
    nodes.push({ type: 'link', url: match[0], href: match[0], children: [{ type: 'text', value: match[0] }] })
    at = match.index + match[0].length
  }
  if (at < text.length) nodes.push({ type: 'text', value: text.slice(at) })
  return nodes
}

export function unplayable({ name, error }: { name: string; error: unknown }): string {
  return error instanceof Error ? error.message : `${name} can’t play in this browser. Use Download to open it on your device.`
}
