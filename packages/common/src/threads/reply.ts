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

export const WAITING = 'Waiting for an earlier task to finish'

export const STARTING = 'Starting computer…'

export const AGAIN = 'data-again'

export const READ = 'data-read'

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

export const WORK = new Set(['data-work', 'data-tool', 'data-calls'])

export type Steps = { calls: ToolCall[]; thoughts: string[] }

// Words and steps in the order they came: each STEP names the last call made before the words it ends. Words, cards and runs are given by their
// place in `parts`. A thought joins the steps before it. After words, it opens the next ones. A reply from before STEP was saved, and one
// from a coder, has its words around its one stretch of work.
export function flowOf({ parts, calls }: { parts: Part[]; calls: ToolCall[] }): (number | Steps)[] {
  const flow: (number | Steps)[] = []
  const stepped = parts.some(({ type }) => type === STEP)
  const work = parts.findIndex(({ type }) => WORK.has(type))
  const card = parts.findIndex(({ type }) => type === 'data-spec')
  // The row of what it handed out says that it did.
  const handed = parts.some(({ type }) => type === 'data-runs')
  let words: number[] = []
  let thoughts: string[] = []
  let next: string[] = []
  let from = 0
  const upTo = (end: number) => {
    const made = calls.slice(from, end).filter((call) => call.status !== 'asked' && !(handed && call.tool === 'delegate' && call.status === 'done'))
    flow.push(...made.length || thoughts.length ? [{ calls: made, thoughts }] : [], ...words)
    words = []
    thoughts = next
    next = []
    from = Math.max(from, end)
  }
  parts.forEach((part, at) => {
    if (at === work && !stepped) flow.push(...words.splice(0))
    if (textIn(part).trim() || at === card || part.type === 'data-runs') words.push(at)
    if (part.type === 'reasoning' && 'text' in part && typeof part.text === 'string' && part.text.trim()) (words.length ? next : thoughts).push(part.text)
    if (part.type === STEP) upTo(calls.findIndex(({ id }) => id === afterOf(part)) + 1)
  })
  upTo(calls.length)
  if (thoughts.length) flow.push({ calls: [], thoughts })
  return flow
}

const dataOf = (part?: Part) => (part && 'data' in part && part.data && typeof part.data === 'object' ? part.data : {}) as { id?: unknown; after?: unknown; calls?: ToolCall[]; error?: unknown }
const afterOf = (part?: Part): unknown => dataOf(part).after

type Turn = { startedAt: number; ms: number }
type Message = { id: string; role: string; parts: Part[]; metadata?: unknown }
type Row = { kind?: string; message?: Message; live?: boolean; queued?: boolean }

// A message that came while the bot worked stays where it was sent: what the bot had done by then is above it, and the rest is below.
export function inPlace<R extends Row>(rows: R[]): R[] {
  const asked = new Map(rows.flatMap(({ message }, at) => message?.role === 'user' ? [[message.id, at] as const] : []))
  const placed = new Set<number>()
  const spots = rows.map((row) => [row])
  rows.forEach((row, at) => {
    const { message } = row
    if (message?.role !== 'assistant') return
    const heard = message.parts.flatMap((part, end) => {
      const to = part.type === READ ? asked.get(String(dataOf(part).id)) : undefined
      return to === undefined ? [] : [{ end, to }]
    })
    if (!heard.length) return
    const read = heard.filter(({ to }) => !placed.has(to))
    const pieces = piecesOf({ message, ends: read.map(({ end }) => end) })
    spots[at] = []
    read.forEach(({ to }, index) => {
      placed.add(to)
      spots[to] = [{ ...rows[to]!, queued: false }]
      const above = !index && at < to ? spots[at]! : spots[to]!
      if (isShown(pieces[index]!)) above.unshift({ ...row, live: false, message: pieces[index]! })
    })
    spots[Math.max(at, ...heard.map(({ to }) => to))]!.push({ ...row, message: pieces.at(-1)! })
  })
  return spots.flat()
}

const isShown = ({ parts }: Message): boolean => parts.some((part) => !!textIn(part).trim() || part.type === 'data-spec' || part.type === 'data-work')

const pieces = new WeakMap<Message, { key: string; made: Message[] }>()

function piecesOf({ message, ends }: { message: Message; ends: number[] }): Message[] {
  const key = ends.join()
  const known = pieces.get(message)
  if (known?.key === key) return known.made
  const { parts } = message
  const meta = (message.metadata ?? {}) as { agentId?: unknown; coder?: unknown }
  const work = parts.filter(({ type }) => type === 'data-work').at(-1)
  const { calls = [], error } = dataOf(work)
  let from = 0
  let done = 0
  const made = [...ends, parts.length].map((end, at): Message => {
    const last = at === ends.length
    const upTo = last ? calls.length : Math.max(done, calls.findIndex(({ id }) => id === afterOf(parts[end])) + 1)
    const own = calls.slice(done, upTo)
    const said = parts.slice(from, end).filter(({ type }) => type !== 'data-work' && type !== READ)
    const step = said.findIndex(({ type }) => type === STEP)
    const opening = own.some(({ id }) => id === afterOf(said[step])) ? 0 : step + 1
    from = end
    done = upTo
    if (work && (own.length || last && error)) said.splice(opening, 0, { ...work, data: { ...dataOf(work), calls: last ? own : own.map((call) => call.status === 'running' ? { ...call, status: 'done' } : call), ...!last && { ms: 0, error: undefined } } } as Part)
    return last ? { ...message, parts: said, metadata: { ...meta, cut: true } } : { id: `${at}-${message.id}`, role: message.role, parts: said, metadata: { agentId: meta.agentId, coder: meta.coder, cut: true, unfolded: true } }
  })
  pieces.set(message, { key, made })
  return made
}

export const isCut = (message: object): boolean => 'metadata' in message && !!message.metadata && typeof message.metadata === 'object' && 'cut' in message.metadata

// The words being written now, by their place in `parts`, or -1. Nothing is once the bot thinks or starts a step after its last words.
export function writingAt(parts: Part[]): number {
  const types = parts.map(({ type }) => type)
  const at = parts.map((part) => !!textIn(part) || part.type === 'data-spec').lastIndexOf(true)
  return at > Math.max(types.lastIndexOf(STEP), types.lastIndexOf('reasoning'), types.lastIndexOf('data-work')) ? at : -1
}

const ANSWER_MIN = 120
const metaIn = ({ metadata }: Message) => (metadata ?? {}) as { taskId?: unknown; jobs?: unknown[]; mainWork?: unknown; agentId?: unknown; stopped?: unknown; failed?: unknown; from?: string; since?: string; turns?: Turn[]; answered?: unknown; news?: unknown; notes?: unknown[]; missing?: string[]; late?: boolean }

// A reply can start one job and send another more work.
export const jobsOf = ({ metadata }: { id: string; metadata?: unknown }): unknown[] => {
  const { taskId, jobs } = metaIn({ id: '', role: '', parts: [], metadata })
  return jobs ?? (taskId ? [taskId] : [])
}

const joined = new WeakMap<Message, { before: Message; made: Message }>()

// What a job led to is part of the reply that started it, so the two are one reply, unless that one had answered already or someone wrote in between.
export function joinWakes<R extends Row>({ rows, lead }: { rows: R[]; lead: string }): R[] {
  return rows.reduce<R[]>((kept, row) => {
    const before = kept.at(-1)
    if (!before?.message || !row.message || !continues({ before: before.message, after: row.message, lead })) return [...kept, row]
    return [...kept.slice(0, -1), { ...row, message: joinOf(before.message, row.message) }]
  }, [])
}

function continues({ before, after, lead }: { before: Message; after: Message; lead: string }): boolean {
  if (before.role !== 'assistant' || after.role !== 'assistant') return false
  const [first, next] = [metaIn(before), metaIn(after)]
  const said = replyText(before.parts).trim()
  const answered = before.parts.some(({ type }) => type === 'data-spec') || (said.length >= ANSWER_MIN && !PLAN.test(said))
  return !!next.mainWork && !next.news && [...jobsOf(before), first.mainWork].includes(next.mainWork) && (first.agentId ?? lead) === (next.agentId ?? lead) && !first.stopped && !first.failed && !answered
}

// When a reply began to work. An answer to a job gets its own id only once it speaks, so what woke it says when.
export const sinceOf = ({ id, metadata }: { id: string; metadata?: unknown }): string => {
  const { since, mainWork, answered } = metaIn({ id, role: '', parts: [], metadata })
  return since ?? (mainWork && typeof answered === 'string' ? answered : id)
}

// The turns a reply is made of: one, or one more for each answer that joined it.
export function turnsOf({ id, parts, metadata }: { id: string; parts: Part[]; metadata?: unknown }): Turn[] {
  const { ms = 0 } = dataOf(parts.filter(({ type }) => type === 'data-work').at(-1)) as { ms?: number }
  return metaIn({ id, role: '', parts: [], metadata }).turns ?? [{ startedAt: sentAt(id), ms }]
}

function joinOf(before: Message, after: Message): Message {
  const known = joined.get(after)
  if (known?.before === before) return known.made
  const works = [before, after].map(({ parts }) => dataOf(parts.filter(({ type }) => type === 'data-work').at(-1)) as { calls?: ToolCall[]; ms?: number; error?: unknown })
  const [first, next] = works.map(({ calls = [] }) => calls)
  const work = { type: 'data-work', id: 'work', data: { calls: [...first!, ...next!], ms: works.reduce((sum, { ms = 0 }) => sum + ms, 0), error: works[1]!.error } }
  // The words that were here keep their place in the parts, so nothing is drawn again when the answer starts.
  const merged = (parts: Part[]) => parts.map((part) => part.type === 'data-work' ? work : part)
  const worked = before.parts.some(({ type }) => type === 'data-work')
  const rest = worked ? after.parts.filter(({ type }) => type !== 'data-work') : merged(after.parts)
  const parts = [...merged(before.parts), { type: STEP, data: { after: first!.at(-1)?.id } }, ...rest]
  const [old, meta] = [metaIn(before), metaIn(after)]
  // A file the first words named can be there by the time the answer names it.
  const words = after.parts.map(textIn).join('\n')
  const missing = [...(old.missing ?? []).filter((path) => !words.includes(path)), ...meta.missing ?? []]
  const made = { ...after, parts, metadata: { ...old, ...meta, jobs: [...new Set([...jobsOf(before), ...jobsOf(after)])], notes: [...old.notes ?? [], ...meta.notes ?? []], missing: old.missing || meta.missing ? missing : undefined, late: old.late ?? !!old.mainWork, from: old.from ?? before.id, since: sinceOf(before), turns: [...turnsOf(before), ...turnsOf(after)] } }
  joined.set(after, { before, made })
  return made
}

const LINE_MAX = 200
const SAME_THOUGHT = 10_000
const PLAN = /^(?:(?:now|next|first),? )?(?!let me (?:know|be |explain|clarify|recap|summari|answer))(?:i['’]ll|i will|let me|i(?:['’]m| am) (?:(?:now|still|currently) )?(?:going to|asking|checking|editing|fixing|getting|handing|investigating|looking|opening|reading|reviewing|running|searching|sending|starting|testing|updating|verifying|waiting|watching|working|writing))\b/i
const FOR_YOU = /\?|https?:|\]\(|MEDIA:|~\/|\/home\//
const LAID_OUT = /\n|:$|^(?:[-*#>|]|\d+\.) /

// Everything a bot writes while it works shows as it comes. Once the reply is done, the short lines between its steps,
// and an opening, written before any step, that only says what it will do, join the steps. An opening that answers stays, and so does anything
// long or with a question, a link, a file or a list. A message that came while the bot worked may be answered in between.
export function asidesOf({ id, parts, metadata }: { id: string; parts: Part[]; metadata?: unknown }): Set<number> {
  const { failed, answers, inputIds, from } = (metadata ?? {}) as { failed?: unknown; answers?: unknown; inputIds?: unknown; from?: unknown }
  const late = [answers, inputIds].flat().some((each) => typeof each === 'string' && sentAt(each) > sentAt(id) + SAME_THOUGHT)
  const types = parts.map((part) => part.type)
  const [first, last] = [types.indexOf(STEP), types.lastIndexOf(STEP)]
  const opening = from || afterOf(parts[first]) ? -1 : first
  if (failed || late || isCut({ metadata }) || !replyText(parts).trim()) return new Set()
  return new Set(parts.flatMap((part, at) => {
    const text = textIn(part).trim()
    return at < last && text && text.length <= LINE_MAX && !FOR_YOU.test(text) && (!!from || !LAID_OUT.test(text)) && (at > opening || PLAN.test(text)) ? [at] : []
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
