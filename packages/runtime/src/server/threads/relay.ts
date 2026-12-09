import { randomBytes } from 'node:crypto'
import type { FastifyReply } from 'fastify'
import type { Selectable } from 'kysely'
import { type UIMessage, type UIMessageChunk } from 'ai'
import { applySpecPatch, pipeJsonRender, SPEC_DATA_PART_TYPE, type JsonPatch } from '@json-render/core'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import * as z from 'zod/mini'
import { AGENT_HOME, ChatMessage, TURN, type ReadTurn, fileInHome, MAX_FILES, THREAD_TITLE_MAX, ToolProgress, UPLOADS, uploadName, Work, type AgentEnd, type ChatCall, type ChatFile, type CreateThread, type HomeFile, type SendChat, type Thread, type ThreadOrigin, type ThreadSource, type ThreadStatus, type ThreadWithMessages, type UploadFile } from '@openhut/common/threads/thread.ts'
import type { Place } from '@openhut/common/channels/channel.ts'
import { replyText, STEP } from '@openhut/common/threads/reply.ts'
import type { Deleted } from '@openhut/common/api.ts'
import { agent as autonomous } from '../../core/agent.ts'
import { db, findRow } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { emit, listen, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { agentService } from '../agents/agent-service.ts'
import { removal } from '../agents/removal.ts'
import { HERE } from '../team/home.ts'
import { newId } from '../platform/secrets.ts'
import type { Caller } from '../team/identity.ts'
import { plugins } from '../../core/plugins.ts'
import { providers } from '../../plugins/models/providers/index.ts'
import { sleep } from '../agents/sleep.ts'
import { turnWork, workFeed } from './work.ts'
import { liveThreads, type LiveTurnHandle } from './live.ts'
import { statusChunk, turns, type TurnEnd, type TurnRun } from './turns.ts'
import { threadMembers, type MemberRow } from './thread-members.ts'
import { orgScope } from '../platform/org-scope.ts'
import { chatFiles } from './chat-files.ts'
import { roster } from '../team/people.ts'
import type { Link, Progress } from '@openhut/common/threads/progress.ts'
import { toLive, TEXT_MS, CHAT_NOTE, MAX_IMAGE_BASE64, MAX_IMAGES_BASE64, MAX_NAME, MAX_NAME_BYTES, TURN_MS, IMAGE_TYPES, SpecPatch, FilePart, PNG, JPEG, type ImagePart, type OpenAiMessage, type AgentRow, type TurnWork } from './thread-service.ts'

export function answerStream({ live, ...input }: { agent: AgentRow; session: string; message: ChatMessage; signal: AbortSignal; work: TurnWork; live: LiveTurnHandle }): ReadableStream<UIMessageChunk> {
  const tapped = pipeJsonRender(relayed(input)).pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) => {
      toLive({ live, chunk })
      controller.enqueue(chunk)
    },
  }))
  return joinText(tapped)
}

export function relayed(input: { agent: AgentRow; session: string; message: ChatMessage; signal: AbortSignal; work: TurnWork }): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start: (controller) => {
      const writer = { write: (chunk: UIMessageChunk) => controller.enqueue(chunk) }
      return relay({ ...input, writer }).then((reason) => {
        if (reason) stopped({ writer, reason })
        controller.close()
      }, (err: unknown) => controller.error(err))
    },
  })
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

export function foldCard(message: UIMessage): UIMessage {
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

export async function relay({ agent, session, message, writer, signal, work }: { agent: AgentRow; session: string; message: ChatMessage; writer: { write: (chunk: UIMessageChunk) => void }; signal: AbortSignal; work?: TurnWork }): Promise<string | undefined> {
  const asked = await openAiOf({ agentId: agent.id, message })
  let text = 0
  let open = false
  let thought = 0
  let thinking = 0
  let finish: string | null | undefined
  let ended = false
  let status = ''
  const say = (text: string) => {
    if (text !== status) writer.write(statusChunk(text))
    status = text
  }
  const timeout = AbortSignal.timeout(TURN_MS)
  const events = autonomous.chat({ agent, session, message: asked, system: CHAT_NOTE, signal: AbortSignal.any([signal, timeout]), id: message.id })
  for await (const event of timedOut({ events, timeout, name: agent.name })) {
    if (event.type === 'error') throw new Error(modelFailure({ name: agent.name, message: event.message }))
    if (event.type === 'done') ({ finish, ended } = event)
    if (event.type === 'status') say(event.text)
    if (event.type === 'tool' || event.type === 'text' || event.type === 'reasoning') say('')
    if (thinking && event.type !== 'reasoning' && event.type !== 'status') {
      writer.write({ type: 'reasoning-end', id: `r${thought}`, providerMetadata: { openhut: { ms: Date.now() - thinking } } })
      thinking = 0
    }
    if (event.type === 'reasoning') {
      if (open) writer.write({ type: 'text-end', id: `t${text}` })
      open = false
      if (!thinking) writer.write({ type: 'reasoning-start', id: `r${++thought}` })
      thinking ||= Date.now()
      writer.write({ type: 'reasoning-delta', id: `r${thought}`, delta: event.delta })
      continue
    }
    if (event.type === 'tool') {
      if (open) writer.write({ type: 'text-end', id: `t${text}` })
      if (open) writer.write({ type: STEP, data: {} })
      open = false
      const shown = await work?.tool(z.safeParse(ToolProgress, event.progress).data ?? {})
      if (shown) writer.write({ type: 'data-work', id: 'work', data: shown })
    }
    if (event.type !== 'text') continue
    if (!open) writer.write({ type: 'text-start', id: `t${++text}` })
    open = true
    writer.write({ type: 'text-delta', id: `t${text}`, delta: event.delta })
  }
  if (thinking) writer.write({ type: 'reasoning-end', id: `r${thought}`, providerMetadata: { openhut: { ms: Date.now() - thinking } } })
  if (open) writer.write({ type: 'text-end', id: `t${text}` })
  if (text || signal.aborted) return undefined
  if (finish === 'cancelled') return `Stopped: ${agent.name} was interrupted before it answered. Ask again.`
  if (!ended && !finish) return dropped(agent.name)
  return `Stopped: ${agent.name} ended its turn without an answer. Ask again.`
}

export async function* timedOut<T>({ events, timeout, name }: { events: AsyncIterable<T>; timeout: AbortSignal; name: string }): AsyncGenerator<T> {
  try {
    yield* events
  } catch (err) {
    if (timeout.aborted) throw new Error(tooLong(name))
    throw err
  }
  if (timeout.aborted) throw new Error(tooLong(name))
}

export const tooLong = (name: string): string => `Stopped: ${name} worked on this for ${TURN_MS / 3_600_000} hours without finishing. Ask again, or split it into smaller steps.`

export const dropped = (name: string): string => `Stopped: the connection to ${name} dropped before it answered. Ask again.`

export function modelFailure({ name, message }: { name: string; message: string }): string {
  log.warn({ event: 'agent.chat_failed', agent: name, error: message.slice(0, 500) })
  if (/\b401\b|not logged in|sign-in|setup-token/i.test(message)) return `${name} isn't ready: its Claude seat isn't signed in. An owner or admin connects the seat in Admin, then try again.`
  if (/\b429\b|rate limit/i.test(message)) return `${name}'s model is rate limited right now. Try again in a few minutes.`
  if (/^(request )?aborted\.?$|timed? ?out/i.test(message.trim())) return `Stopped: ${name}'s model took too long to answer. Ask again.`
  if (/needs a yes/i.test(message)) return `${name} is waiting for your OK to use OpenHut credits.`
  if (/\b402\b|out of credits|insufficient credits/i.test(message)) return `${name}'s model is out of credits.`
  return `${name}'s model failed: ${shortReason(message)}`
}

export function shortReason(message: string): string {
  const plain = message.replace(/^(HTTP\s*)?\d{3}\s*[:\-]\s*/i, '').trim()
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

export async function openAiOf({ agentId, message }: { agentId: string; message: ChatMessage }): Promise<OpenAiMessage> {
  const text = message.parts.map((part) => part.type === 'text' && typeof part.text === 'string' ? part.text : '').join('').trim()
  const files = filesOf(message)
  if (!files.length) return { role: message.role, content: text }
  const listed = [text, `Attached files:\n${files.map((file) => `- ${file.url} (${file.mediaType})`).join('\n')}`].filter(Boolean).join('\n\n')
  const images = await imagesOf({ agentId, files })
  return { role: message.role, content: images.length ? [{ type: 'text', text: listed }, ...images] : listed }
}

export async function imagesOf({ agentId, files }: { agentId: string; files: FilePart[] }): Promise<ImagePart[]> {
  const images: ImagePart[] = []
  let total = 0
  for (const file of files.filter((each) => IMAGE_TYPES.includes(each.mediaType))) {
    const bytes = await chatFiles.read({ agentId, ref: { kind: 'file', name: fileInHome(file.url) ?? '' } }).catch(() => null)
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

// The agent's own model calls (every model provider's upstream) aren't tool use.

export const PLUMBING = [...Object.values(providers).map((provider) => provider.upstream.name)]

export function shownCall(tool: string) {
  return !PLUMBING.some((upstream) => tool.startsWith(`${upstream} `))
}

export function withoutPlumbing(message: ChatMessage): ChatMessage {
  const parts = message.parts.flatMap((part) => {
    if (part.type !== 'data-calls' || !Array.isArray(part.data)) return [part]
    const data = (part.data as ChatCall[]).filter((call) => shownCall(call.tool))
    return data.length ? [{ ...part, data }] : []
  })
  return { ...message, parts }
}
