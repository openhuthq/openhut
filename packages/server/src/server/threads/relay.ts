import { type UIMessage, type UIMessageChunk } from 'ai'
import { applySpecPatch, SPEC_DATA_PART_TYPE, type JsonPatch } from '@json-render/core'
import * as z from 'zod/mini'
import { ChatMessage, fileInHome, MAX_FILES, ToolProgress, UPLOADS, uploadName, Work, type ChatCall, type StepUse } from '@openhut/common/threads/thread.ts'
import { AGAIN, READ, STEP } from '@openhut/common/threads/reply.ts'
import { PROVIDERS } from '@openhut/common/models/provider.ts'
import { bot as autonomous } from '../../core/bot.ts'
import { log } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { settings } from '../platform/settings.ts'
import { seatLimits } from '../admin/seat-limits.ts'
import { providers } from '../../plugins/models/providers/index.ts'
import { type LiveTurnHandle } from './live.ts'
import { statusChunk } from './turns.ts'
import { pipeCards } from './card-stream.ts'
import { chatFiles } from './chat-files.ts'
import { BOOKKEEPING } from './work.ts'
import { SILENT, toLive, TEXT_MS, CHAT_NOTE, MAX_IMAGE_BASE64, MAX_IMAGES_BASE64, MAX_NAME, MAX_NAME_BYTES, TURN_MS, IMAGE_TYPES, SpecPatch, FilePart, PNG, JPEG, type ImagePart, type OpenAiMessage, type BotRow, type TurnWork } from './thread-service.ts'

const SILENT_PART = 'data-silent'
const SILENT_SIGNS = ['[SILENT]', '[NO_REPLY]', '[NO REPLY]', 'SILENT', 'NO_REPLY', 'NO REPLY']

type AnswerInput = { agent: BotRow; session: string; message: ChatMessage; signal: AbortSignal; work: TurnWork; from?: string; onTokens?: (tokens: number) => void }

export async function* answerStream({ live, ...input }: AnswerInput & { live: LiveTurnHandle }): AsyncGenerator<UIMessageChunk> {
  let failed: unknown
  const said = new ReadableStream<UIMessageChunk>({
    start: (controller) => relay({ ...input, writer: { write: (chunk) => controller.enqueue(chunk) } })
      .then((reason) => { if (reason) throw new HttpError(502, reason) })
      .catch((err: unknown) => { failed = err })
      .finally(() => controller.close()),
  })
  yield* joinText(pipeCards(said).pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) => {
      toLive({ live, chunk })
      controller.enqueue(chunk)
    },
  })))
  if (failed !== undefined) throw failed
}

export function stopped({ writer, reason }: { writer: { write: (chunk: UIMessageChunk) => void }; reason: string }): void {
  writer.write({ type: 'text-start', id: 'stopped' })
  writer.write({ type: 'text-delta', id: 'stopped', delta: reason })
  writer.write({ type: 'text-end', id: 'stopped' })
}

export function joinText(stream: ReadableStream<UIMessageChunk>): ReadableStream<UIMessageChunk> {
  let pending: Extract<UIMessageChunk, { type: 'text-delta' }> | undefined
  let timer: NodeJS.Timeout | undefined
  const flush = (controller: TransformStreamDefaultController<UIMessageChunk>) => {
    clearTimeout(timer)
    timer = undefined
    if (pending && controller.desiredSize !== null) controller.enqueue(pending)
    pending = undefined
  }
  return stream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) => {
      if (chunk.type === 'text-delta' && pending?.id === chunk.id) {
        pending = { ...pending, delta: pending.delta + chunk.delta }
        return
      }
      flush(controller)
      if (chunk.type !== 'text-delta') return controller.enqueue(chunk)
      pending = chunk
      timer = setTimeout(() => flush(controller), TEXT_MS).unref()
    },
    flush,
  }))
}

export function mayBeSilent(text: string): boolean {
  return SILENT.test(text) || SILENT_SIGNS.some((sign) => sign.startsWith(text.trimStart().toUpperCase()))
}

export function showSilent(message: UIMessage): UIMessage {
  return { ...message, parts: message.parts.map((part) => part.type === SILENT_PART && 'data' in part ? { type: 'text', text: String(part.data) } : part) }
}

export function foldCard(message: UIMessage): UIMessage {
  const cut = message.parts.findIndex(({ type }) => type === READ)
  if (cut >= 0) return { ...message, parts: [...foldCard({ ...message, parts: message.parts.slice(0, cut) }).parts, message.parts[cut]!, ...foldCard({ ...message, parts: message.parts.slice(cut + 1) }).parts] }
  const patches = message.parts.flatMap((part) => part.type === SPEC_DATA_PART_TYPE ? z.safeParse(SpecPatch, part.data).data ?? [] : [])
  if (!patches.length) return message
  const spec = { root: '', elements: {} }
  for (const { patch } of patches) applySpecPatch(spec, patch as JsonPatch)
  const first = message.parts.findIndex((part) => part.type === SPEC_DATA_PART_TYPE)
  return { ...message, parts: message.parts.flatMap((part, index) => {
    if (index === first) return [{ type: SPEC_DATA_PART_TYPE, data: { type: 'flat', spec } }]
    return part.type === SPEC_DATA_PART_TYPE ? [] : [part]
  }) }
}

export async function relay({ agent: bot, session, message, writer, signal, work, from, onTokens }: Omit<AnswerInput, 'work'> & { writer: { write: (chunk: UIMessageChunk) => void }; work?: TurnWork }): Promise<string | undefined> {
  const asked = await openAiOf({ botId: bot.id, message })
  let text = 0
  let open = false
  let spoke = false
  let cut = false
  let after: string | undefined
  let held = ''
  let thought = 0
  let thinking = 0
  let finish: string | null | undefined
  let ended = false
  let status = ''
  const say = (text: string, use?: StepUse) => {
    if (text !== status) writer.write(statusChunk(text, use))
    status = text
  }
  // What a broken try wrote stays until the next one writes, so nothing is lost when no try works.
  const startOver = () => {
    if (cut) writer.write({ type: AGAIN, data: {} })
    cut = false
  }
  const write = (delta: string) => {
    startOver()
    if (!open) writer.write({ type: 'text-start', id: `t${++text}`, providerMetadata: { openhut: { at: Date.now() } } })
    open = true
    spoke = true
    writer.write({ type: 'text-delta', id: `t${text}`, delta })
  }
  const release = () => {
    if (held && SILENT.test(held)) {
      startOver()
      writer.write({ type: SILENT_PART, id: `s${++text}`, data: held })
    } else if (held) write(held)
    held = ''
  }
  const timeout = AbortSignal.timeout(TURN_MS)
  const events = autonomous.chat({ agent: bot, session, message: asked, system: CHAT_NOTE, webSearch: true, signal: AbortSignal.any([signal, timeout]), id: message.id, from, onTokens })
  let since = Date.now()
  let seen = 0
  for await (const event of timedOut({ events, timeout, name: bot.name })) {
    if (event.type === 'error') throw new Error(modelFailure({ bot, message: event.message }))
    if (event.type === 'done') ({ finish, ended } = event)
    if (event.type === 'status') say(event.text, event.text === status ? undefined : await work?.use(event) ?? {})
    if (event.type === 'taken') writer.write({ type: READ, data: { id: event.id, after } })
    if (event.type === 'text' || event.type === 'reasoning') say('')
    if (thinking && event.type !== 'reasoning' && event.type !== 'status') {
      writer.write({ type: 'reasoning-end', id: `r${thought}`, providerMetadata: { openhut: { at: seen, ms: Date.now() - thinking, after } } })
      thinking = 0
    }
    if (event.type === 'tool' || event.type === 'reasoning') release()
    if (event.type === 'again') {
      held = ''
      if (open) writer.write({ type: 'text-end', id: `t${text}` })
      cut ||= spoke
      open = false
      spoke = false
    }
    if (event.type === 'reasoning') {
      if (open) writer.write({ type: 'text-end', id: `t${text}` })
      open = false
      if (!thinking) {
        seen = Date.now()
        writer.write({ type: 'reasoning-start', id: `r${++thought}`, providerMetadata: { openhut: { at: seen, after } } })
      }
      thinking ||= since
      writer.write({ type: 'reasoning-delta', id: `r${thought}`, delta: event.delta })
      continue
    }
    since = Date.now()
    if (event.type === 'tool') {
      startOver()
      if (open) writer.write({ type: 'text-end', id: `t${text}` })
      if (spoke) writer.write({ type: STEP, data: { after } })
      open = false
      spoke = false
      const shown = await work?.tool(z.safeParse(ToolProgress, event.progress).data ?? {})
      if (shown) writer.write({ type: 'data-work', id: 'work', data: shown })
      after = shown?.calls.at(-1)?.id ?? after
      say('')
    }
    if (event.type !== 'text') continue
    held += event.delta
    if (!open && mayBeSilent(held)) continue
    write(held)
    held = ''
  }
  release()
  if (thinking) writer.write({ type: 'reasoning-end', id: `r${thought}`, providerMetadata: { openhut: { at: seen, ms: Date.now() - thinking, after } } })
  if (open) writer.write({ type: 'text-end', id: `t${text}` })
  if ((text && !cut) || signal.aborted) return undefined
  if (finish === 'cancelled') return `${bot.name} was interrupted before it answered. Ask again.`
  if (!ended && !finish) return dropped(bot.name)
  return withoutAnswer(bot.name)
}

export const withoutAnswer = (name: string): string => `${name} ended its turn without an answer. Ask again.`

export async function* timedOut<T>({ events, timeout, name }: { events: AsyncIterable<T>; timeout: AbortSignal; name: string }): AsyncGenerator<T> {
  try {
    yield* events
  } catch (err) {
    if (timeout.aborted) throw new Error(tooLong(name))
    throw err
  }
  if (timeout.aborted) throw new Error(tooLong(name))
}

export const tooLong = (name: string): string => `${name} worked on this for ${TURN_MS / 3_600_000} hours without finishing. Ask again, or split it into smaller steps.`

export const dropped = (name: string): string => `The connection to ${name} dropped before it answered. Ask again.`

export function modelFailure({ bot: { name, model }, message, now = Date.now() }: { bot: { name: string; model: string }; message: string; now?: number }): string {
  log.warn({ event: 'agent.chat_failed', agent: name, error: message.slice(0, 500) })
  const provider = PROVIDERS.find(({ id }) => id === model.split(':')[0])
  const it = provider?.short ?? `${name}'s model`
  const other = `pick another model in ${name}'s settings`
  if (/\b401\b|not logged in|sign-in|setup-token/i.test(message)) return `${it} isn't connected any more. An owner or admin can connect it again in Settings › AI Providers.`
  if (/\b402\b|out of credits|insufficient[ _](credits|quota)/i.test(message)) return `${it} is out of credits. Add some there, or ${other}.`
  const resets = planResets({ provider: provider?.id, message, now })
  if (resets) return `Your ${it} plan is used up until ${whenOf({ at: resets, now })}. To go on now, ${other}.`
  if (/\b(429|529)\b|rate limit|usage limit|overloaded/i.test(message)) return `${it} can't take more requests right now. Try again in a few minutes, or ${other}.`
  if (/^(request )?aborted\.?$|timed? ?out/i.test(message.trim())) return `${it} took too long to answer. Ask again.`
  if (/^5\d\d\b|upstream|fetch failed|connection error|socket|\bECONN/i.test(message)) return `${it} isn't answering right now. Try again in a few minutes, or ${other}.`
  if (message.startsWith('The bot couldn\'t answer: ')) return `${it} stopped before it answered. Ask again, or ${other}.`
  return `${name}'s model failed: ${shortReason(message)}`
}

function planResets({ provider, message, now }: { provider?: string; message: string; now: number }): number | undefined {
  const minutes = /usage limit.*try again in ~(\d+) min/is.exec(message)?.[1]
  if (minutes) return now + Number(minutes) * 60_000
  if (provider !== 'claude' || !/\b429\b|rate limit/i.test(message)) return undefined
  const full = seatLimits.latest().flatMap(({ percent, resetsAt }) => percent >= 100 && resetsAt ? [Date.parse(resetsAt)] : []).filter((at) => at > now)
  return full.length ? Math.max(...full) : undefined
}

function whenOf({ at, now }: { at: number; now: number }): string {
  const zone = { timeZone: settings.timeZone() }
  const day = new Intl.DateTimeFormat('en-US', { ...zone, weekday: 'long', month: 'long', day: 'numeric' })
  const time = new Intl.DateTimeFormat('en-US', { ...zone, hour: 'numeric', minute: '2-digit' }).format(at)
  return day.format(at) === day.format(now) ? time : `${day.format(at)} at ${time}`
}

export function shortReason(message: string): string {
  const told = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(message)?.[1]?.replace(/\\n/g, ' ').replace(/\\(.)/g, '$1')
  const plain = (told ?? message).replace(/^(HTTP\s*)?\d{3}\s*[:\-]\s*/i, '').trim()
  const first = plain.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? plain
  return first.length > 140 ? `${first.slice(0, 139).trimEnd()}…` : first
}

export function checkFiles(message: ChatMessage): void {
  const parts = message.parts.filter((part) => part.type === 'file')
  if (parts.length > MAX_FILES) throw new HttpError(400, `Attach at most ${MAX_FILES} files to one message.`, { param: 'message' })
  if (filesOf(message).length !== parts.length) throw new HttpError(400, `Each attached file must be uploaded to this chat first, so its path is in ${UPLOADS}.`, { param: 'message' })
}

export function filesOf(message: ChatMessage): FilePart[] {
  return message.parts.flatMap((part) => {
    const file = z.safeParse(FilePart, part).data
    return file && uploadName(file.url) ? [file] : []
  })
}

export async function openAiOf({ botId, message }: { botId: string; message: ChatMessage }): Promise<OpenAiMessage> {
  const text = message.parts.map((part) => part.type === 'text' && typeof part.text === 'string' ? part.text : '').join('').trim()
  const files = filesOf(message)
  if (!files.length) return { role: message.role, content: text }
  const listed = [text, `Attached files:\n${files.map((file) => `- ${file.url} (${file.mediaType})`).join('\n')}`].filter(Boolean).join('\n\n')
  const images = await imagesOf({ botId, files })
  return { role: message.role, content: images.length ? [{ type: 'text', text: listed }, ...images] : listed }
}

export async function imagesOf({ botId, files }: { botId: string; files: FilePart[] }): Promise<ImagePart[]> {
  const images: ImagePart[] = []
  let total = 0
  for (const file of files.filter((each) => IMAGE_TYPES.includes(each.mediaType))) {
    const bytes = await chatFiles.read({ botId, ref: { kind: 'file', name: fileInHome(file.url) ?? '' } }).catch(() => null)
    const body = bytes?.toString('base64')
    const type = bytes && imageTypeOf(bytes.subarray(0, 12))
    if (!body || !type || body.length > MAX_IMAGE_BASE64 || total + body.length > MAX_IMAGES_BASE64) continue
    total += body.length
    images.push({ type: 'image_url', image_url: { url: `data:${type};base64,${body}` } })
  }
  return images
}

export function imageTypeOf(head: Buffer): string | undefined {
  if (head.subarray(0, 4).equals(PNG)) return 'image/png'
  if (head.subarray(0, 3).equals(JPEG)) return 'image/jpeg'
  if (head.toString('latin1', 0, 4) === 'GIF8') return 'image/gif'
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return undefined
}

export function safeFileName(name: string): string {
  const cleaned = (name.split(/[/\\]/).pop() ?? '').normalize('NFC').replace(/[^\p{L}\p{N}._ ()+,=@-]+/gu, '-').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}_(+,=@]+/u, '').trim()
  const chars = Array.from(cleaned || 'file')
  const dot = chars.lastIndexOf('.')
  const ext = dot > 0 && chars.length - dot <= 16 ? chars.slice(dot) : []
  const stem = ext.length ? chars.slice(0, dot) : chars
  while (stem.length > 1 && (stem.length + ext.length > MAX_NAME || Buffer.byteLength([...stem, ...ext].join('')) > MAX_NAME_BYTES)) stem.pop()
  return [...stem, ...ext].join('')
}

// The bot's own model calls (every model provider's upstream) aren't tool use.

export const PLUMBING = [...Object.values(providers).map((provider) => provider.upstream.name)]

export function shownCall(tool: string) {
  return !PLUMBING.some((upstream) => tool.startsWith(`${upstream} `))
}

export function withoutPlumbing(message: ChatMessage): ChatMessage {
  const parts = message.parts.flatMap((part) => {
    if (part.type === 'data-work') {
      const work = z.safeParse(Work, part.data).data
      if (!work?.calls.some((call) => call.tool === BOOKKEEPING)) return [part]
      const calls = work.calls.filter((call) => call.tool !== BOOKKEEPING)
      return calls.length || work.error ? [{ ...part, data: { ...work, calls } }] : []
    }
    if (part.type !== 'data-calls' || !Array.isArray(part.data)) return [part]
    const data = (part.data as ChatCall[]).filter((call) => shownCall(call.tool))
    return data.length ? [{ ...part, data }] : []
  })
  return { ...message, parts }
}
