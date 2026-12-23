import * as z from 'zod/mini'
import { Progress } from './progress.ts'
import { Timestamp } from '../api.ts'
import { Place } from '../channels/channel.ts'

export const ChatMessage = z.looseObject({
  id: z.string().check(z.maxLength(100)),
  role: z.enum(['user', 'assistant']),
  parts: z.array(z.looseObject({ type: z.string() })).check(z.maxLength(500)),
})
export type ChatMessage = z.infer<typeof ChatMessage>

export type OldPart = 'data-tool' | 'data-calls' | 'data-changes' | 'data-step'
export type ReplyPart = 'data-work' | 'data-spec' | 'data-asks' | 'data-artifact' | 'data-asked' | 'data-runs' | 'data-notified' | 'data-webhook-setup'
export type PartKind = 'text' | 'reasoning' | 'file' | ReplyPart | OldPart

export const ThreadSource = z.enum(['app', 'routine', 'webhook', 'discord', 'slack', 'telegram'])
export type ThreadSource = z.infer<typeof ThreadSource>

export const ThreadOrigin = z.object({
  platform: ThreadSource,
  label: z.string(),
  url: z.optional(z.string()),
})
export type ThreadOrigin = z.infer<typeof ThreadOrigin>

export const MessageMention = z.object({ id: z.string(), kind: z.enum(['agent', 'person', 'role', 'channel']), name: z.string() })
export type MessageMention = z.infer<typeof MessageMention>

export const ThreadStatus = z.enum(['needs', 'working', 'failed', 'stopped', 'done'])
export type ThreadStatus = z.infer<typeof ThreadStatus>

export const THREAD_TITLE_MAX = 80

export const BotTurn = z.object({ agentId: z.string(), state: z.enum(['queued', 'running']), startedAt: Timestamp })
export type BotTurn = z.infer<typeof BotTurn>

export const BotEnd = z.object({ agentId: z.string(), outcome: z.enum(['answered', 'failed', 'stopped']), at: Timestamp, failedInARow: z.int() })
export type BotEnd = z.infer<typeof BotEnd>

export const RetryReply = z.object({ messageId: z.string() })
export type RetryReply = z.infer<typeof RetryReply>

export const Thread = z.object({
  id: z.string(),
  object: z.literal('thread'),
  activeWork: z.optional(z.boolean()),
  mine: z.optional(z.boolean()),
  agentId: z.string(),
  lead: z.string(),
  members: z.array(z.string()),
  title: z.string(),
  origin: ThreadOrigin,
  place: z.nullable(Place),
  readOnly: z.boolean(),
  continueUrl: z.nullable(z.string()),
  waiting: z.boolean(),
  activeTurn: z.nullable(z.string()),
  turns: z.array(BotTurn),
  ends: z.array(BotEnd),
  preview: z.string(),
  archivedAt: z.nullable(Timestamp),
  archived: z.boolean(),
  snoozedUntil: z.optional(z.nullable(Timestamp)),
  startedBy: z.nullable(z.string()),
  status: z.nullable(ThreadStatus),
  seenAt: z.nullable(Timestamp),
  source: ThreadSource,
  titleBy: z.enum(['auto', 'person']),
  progress: z.nullable(Progress),
  createdAt: Timestamp,
  updatedAt: Timestamp,
})
export type Thread = z.infer<typeof Thread>

export const ThreadWithMessages = z.extend(Thread, { messages: z.array(ChatMessage) })
export type ThreadWithMessages = z.infer<typeof ThreadWithMessages>


const People = z.array(z.email().check(z.maxLength(254), z.toLowerCase())).check(z.maxLength(20))

export const SendChat = z.object({
  trigger: z.enum(['submit-message', 'regenerate-message']),
  message: z.optional(ChatMessage),
  messageId: z.optional(z.string()),
  people: z.optional(People),
})
export type SendChat = z.infer<typeof SendChat>

export const ChatCall = z.object({
  tool: z.string(),
  connectionName: z.nullable(z.string()),
  outcome: z.enum(['allowed', 'asked', 'denied', 'failed']),
  reason: z.string(),
  ms: z.number(),
})
export type ChatCall = z.infer<typeof ChatCall>

export const ToolCall = z.object({
  id: z.string(),
  tool: z.string(),
  app: z.nullable(z.string()),
  connectionId: z.optional(z.string()),
  kind: z.enum(['read', 'change', 'delete', 'other']),
  label: z.string(),
  past: z.string(),
  input: z.optional(z.string()),
  output: z.optional(z.string()),
  error: z.optional(z.string()),
  ms: z.number(),
  at: z.optional(z.number()),
  status: z.enum(['running', 'done', 'failed', 'blocked', 'asked']),
})
export type ToolCall = z.infer<typeof ToolCall>

export const Work = z.object({ calls: z.array(ToolCall), ms: z.number(), error: z.optional(z.string()) })
export type Work = z.infer<typeof Work>

export const WAITING = 'Waiting for an earlier task to finish'
export type TurnStatus = { text: string }

export const ToolProgress = z.looseObject({ tool: z.optional(z.string()), name: z.optional(z.string()), label: z.optional(z.string()) })
export type ToolProgress = z.infer<typeof ToolProgress>

export const BOT_HOME = '/opt/data/home'
export const UPLOADS = `${BOT_HOME}/uploads`
export const MAX_FILE_BYTES = 100 << 20
export const PLAYABLE: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac' }
export const MAX_FILES = 10
export const MAX_HOME_DEPTH = 32

export const StopThread = z.object({ agentId: z.optional(z.string()), keep: z.optional(z.enum(['true', 'false'])) })
export type StopThread = z.infer<typeof StopThread>

export const UploadFile = z.object({
  name: z.string().check(z.minLength(1), z.maxLength(255)),
  type: z.optional(z.string().check(z.maxLength(100))),
})
export type UploadFile = z.infer<typeof UploadFile>

export const DeleteThread = z.nullish(z.object({ uploads: z.optional(z.array(z.string().check(z.maxLength(1024))).check(z.maxLength(MAX_FILES))) }))
export type DeleteThread = z.infer<typeof DeleteThread>

export const ReadFile = z.object({ path: z.string().check(z.minLength(1), z.maxLength(1024)) })
export type ReadFile = z.infer<typeof ReadFile>

export const ChatFile = z.object({
  object: z.literal('file'),
  name: z.string(),
  path: z.string(),
  size: z.number(),
  mediaType: z.string(),
})
export type ChatFile = z.infer<typeof ChatFile>

export const LookUpFiles = z.object({ paths: z.array(z.string().check(z.minLength(1), z.maxLength(1024))).check(z.maxLength(50)) })
export type LookUpFiles = z.infer<typeof LookUpFiles>

export const HomeFile = z.object({ object: z.literal('file'), name: z.string(), path: z.string(), size: z.number() })
export type HomeFile = z.infer<typeof HomeFile>

export function uploadName(path: string): string | undefined {
  const inside = path.startsWith(`${UPLOADS}/`) ? fileInHome(path)?.split('/') : undefined
  return inside?.length === 2 ? inside[1] : undefined
}

export const BARE_PATH = /(?<=^|[\s(["']|MEDIA:)(?:\/opt\/data\/home|~)\/[^\s"'`<>()[\]]*?\.[A-Za-z0-9]{1,10}(?=$|[\s)\]"',;:!?]|\.(?:\s|$))/g
const MAX_PATHS = 50

export function homePathsIn(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(BARE_PATH), (match) => match[0]).filter((path) => fileInHome(path) !== undefined))].slice(0, MAX_PATHS)
}

export function fileInHome(path: string): string | undefined {
  const full = path.startsWith('~/') ? `${BOT_HOME}${path.slice(1)}` : path
  if (!full.startsWith(`${BOT_HOME}/`) || full.length > 1024) return undefined
  const segments = full.slice(BOT_HOME.length + 1).split('/')
  return segments.length <= MAX_HOME_DEPTH && segments.every((segment) => segment && segment !== '.' && segment !== '..' && !segment.includes('\0')) ? segments.join('/') : undefined
}

export const ThreadFile = z.object({ path: z.string().check(z.minLength(1), z.maxLength(1024)), name: z.optional(z.string().check(z.maxLength(255))), mediaType: z.string().check(z.maxLength(100)) })
export type ThreadFile = z.infer<typeof ThreadFile>

export const CreateThread = z.object({
  agentIds: z.array(z.string().check(z.maxLength(64))).check(z.minLength(1), z.maxLength(10)),
  text: z.string().check(z.maxLength(100_000)),
  files: z.optional(z.array(ThreadFile).check(z.maxLength(MAX_FILES))),
  people: z.optional(People),
})
export type CreateThread = z.infer<typeof CreateThread>

export const UpdateThread = z.object({ title: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(THREAD_TITLE_MAX))), progress: z.optional(z.enum(['working', 'done'])), archived: z.optional(z.boolean()), snoozedUntil: z.optional(z.nullable(Timestamp)), seen: z.optional(z.literal(true)) })
export type UpdateThread = z.infer<typeof UpdateThread>

export const MOVED = 'x-moved-to'
export const TURN = 'x-openhut-turn'

export const TurnParams = z.object({ id: z.string(), turnId: z.string() })
export const ReadTurn = z.object({ offset: z.optional(z.string().check(z.regex(/^(-1|\d{1,9})$/))), live: z.optional(z.enum(['long-poll'])), cursor: z.optional(z.string()) })
export type ReadTurn = z.infer<typeof ReadTurn>

export const GetThread = z.object({ messages: z.optional(z.enum(['true', 'false'])) })
export type GetThread = z.infer<typeof GetThread>

export const ListThreads = z.object({ archived: z.optional(z.enum(['true', 'false'])), mine: z.optional(z.enum(['1', 'true'])), progress: z.optional(z.enum(['1', 'true'])) })
export type ListThreads = z.infer<typeof ListThreads>


