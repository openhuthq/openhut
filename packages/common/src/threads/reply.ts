import { sentAt } from './days.ts'
import type { ToolCall } from './thread.ts'

// The current bot is already named in the header. Preserve all other mentions.
export function addressedText(text: string, bot: string, metadata: unknown) {
  if (!text.startsWith('@') || !metadata || typeof metadata !== 'object' || !('mentions' in metadata) || !Array.isArray(metadata.mentions)) return text
  const name = metadata.mentions.find(m => m?.kind === 'agent' && m.id === bot)?.name
  const tag = '@' + name
  return name && text.startsWith(tag + ' ') ? text.slice(tag.length).trimStart() || text : text
}

export const STEP = 'data-step'

export const AGAIN = 'data-again'

type Part = { type: string }

// A model that fails half way writes its answer again from the start, so the words it left behind go.
export function withoutCut<P extends Part>(parts: P[]): P[] {
  return parts.reduce<P[]>((kept, part) => {
    if (part.type !== AGAIN) return [...kept, part]
    const from = kept.map(({ type }) => type).lastIndexOf(STEP)
    return kept.filter(({ type }, at) => at <= from || !['text', 'data-spec'].includes(type))
  }, [])
}

const textIn = (part: Part): string => part.type === 'text' && 'text' in part && typeof part.text === 'string' ? part.text : ''

export function replyOf<P extends Part>(parts: P[]): { notes: string[]; reply: P[] } {
  const at = parts.map((part) => part.type).lastIndexOf(STEP)
  return { notes: parts.slice(0, at + 1).map(textIn).filter((text) => text.trim()), reply: parts.slice(at + 1) }
}

export const replyText = (parts: Part[]): string => replyOf(parts).reply.map(textIn).filter(Boolean).join('\n\n')

// While a bot works, its words and its steps show in the order they came: each STEP names the last call made before the words it ends.
// Words and cards are given by their place in `parts`.
export function flowOf({ parts, calls }: { parts: Part[]; calls: ToolCall[] }): (number | ToolCall[])[] {
  const flow: (number | ToolCall[])[] = []
  let words: number[] = []
  let from = 0
  const upTo = (end: number) => {
    const made = calls.slice(from, end).filter((call) => call.status !== 'asked')
    flow.push(...made.length ? [made] : [], ...words)
    words = []
    from = Math.max(from, end)
  }
  parts.forEach((part, at) => {
    if (textIn(part).trim() || (part.type === 'data-spec' && parts.findIndex(({ type }) => type === part.type) === at)) words.push(at)
    if (part.type === STEP) upTo(calls.findIndex(({ id }) => id === afterOf(part)) + 1)
  })
  upTo(calls.length)
  return flow
}

const afterOf = (part: Part): unknown => 'data' in part && part.data && typeof part.data === 'object' && 'after' in part.data ? part.data.after : undefined

// Nothing is being written once the bot thinks or starts a step after its last words.
export function isWriting(parts: Part[]): boolean {
  const types = parts.map(({ type }) => type)
  return parts.slice(Math.max(types.lastIndexOf(STEP), types.lastIndexOf('reasoning')) + 1).some((part) => !!textIn(part) || part.type === 'data-spec')
}

const LINE_MAX = 200
const SAME_THOUGHT = 10_000
const PLAN = /^(?:(?:now|next|first),? )?(?:i['’]ll|i['’]m going to|let me)\b/i
const FOR_YOU = /[\n?]|:$|https?:|\]\(|MEDIA:|~\/|\/home\/|^(?:[-*#>|]|\d+\.) /

// Everything a bot writes while it works shows as it comes. Once the reply is done, the short lines between its steps,
// and an opening that only says what it will do, join the steps. An opening that answers stays, and so does anything
// long or with a question, a link, a file or a list. A message that came while the bot worked may be answered in between.
export function asidesOf({ id, parts, metadata }: { id: string; parts: Part[]; metadata?: unknown }): Set<number> {
  const { failed, answers, inputIds } = (metadata ?? {}) as { failed?: unknown; answers?: unknown; inputIds?: unknown }
  const late = [answers, inputIds].flat().some((each) => typeof each === 'string' && sentAt(each) > sentAt(id) + SAME_THOUGHT)
  const types = parts.map((part) => part.type)
  const [first, last] = [types.indexOf(STEP), types.lastIndexOf(STEP)]
  if (failed || late || !replyText(parts).trim()) return new Set()
  return new Set(parts.flatMap((part, at) => {
    const text = textIn(part).trim()
    return at < last && text && text.length <= LINE_MAX && !FOR_YOU.test(text) && (at > first || PLAN.test(text)) ? [at] : []
  }))
}

const MARKED = /(\*{1,3}|~~)(\S(?:.*?\S)?)\1/g

export function plainLine(markdown: string): string {
  return markdown.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*```[\w-]*[ \t]*$|^#+ |^\s*[*+] |`/gm, '')
    .replace(MARKED, '$2').replace(/\s+/g, ' ').trim()
}

// What Copy gives an app that shows no formatting: the words and their links, with each code block as it is.
export function wordsOf(markdown: string): string {
  const link = (_: string, label: string, url: string) => /^https?:/.test(url) && url !== label ? `${label} (${url})` : label
  const words = (text: string) => text.replace(/!?\[([^\]]*)\]\(([^)\s]*)[^)]*\)/g, link).replace(/^#+ |`/gm, '').replace(MARKED, '$2')
  return markdown.split(/^[ \t]*```.*\n?/m).map((part, at) => at % 2 ? part : words(part)).join('').trim()
}

const QUOTE_MAX = 500

export function quoteOf(parts: Part[]): string {
  const file = parts.find((part) => part.type === 'file')
  const text = plainLine(replyText(parts))
  return text.slice(0, QUOTE_MAX) || (file && 'filename' in file && typeof file.filename === 'string' ? file.filename : 'An attachment')
}

// Someone with no name yet is saved by their email.
export const stoppedText = ({ by, me }: { by: unknown; me?: { name?: string; email?: string } }): string => {
  if (typeof by !== 'string') return 'Stopped.'
  return `${by === me?.name || by === me?.email ? 'You' : by.split('@')[0]} stopped this reply.`
}

export const readsLater = ({ bot, same }: { bot: string; same: boolean }): string => same ? `${bot} reads this after the current step` : `${bot} answers this after the current reply`
