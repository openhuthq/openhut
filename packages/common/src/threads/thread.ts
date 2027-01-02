import { BARE_PATH, BOT_HOME, fileInHome, VIDEO_TYPES } from './home.ts'
import * as z from 'zod/mini'
import { Progress } from './progress.ts'
import { Timestamp } from '../api.ts'
import { Place } from '../channels/channel.ts'
import { CODERS } from '../bots/coder.ts'

export const ChatMessage = z.looseObject({
  id: z.string().check(z.maxLength(100)),
  role: z.enum(['user', 'assistant']),
  parts: z.array(z.looseObject({ type: z.string() })).check(z.maxLength(500)),
})
export type ChatMessage = z.infer<typeof ChatMessage>

export type OldPart = 'data-tool' | 'data-calls' | 'data-changes' | 'data-step' | 'data-again' | 'data-read'
export type ReplyPart = 'data-work' | 'data-spec' | 'data-asks' | 'data-artifact' | 'data-runs' | 'data-checks' | 'data-notified' | 'data-webhook-setup'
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

export const Command = z.object({ id: z.string(), title: z.string(), startedAt: Timestamp })
export type Command = z.infer<typeof Command>

export const Thread = z.object({
  id: z.string(),
  object: z.literal('thread'),
  activeWork: z.optional(z.boolean()),
  parentId: z.optional(z.string()),
  computerStarting: z.optional(z.boolean()),
  commands: z.optional(z.array(Command)),
  root: z.optional(z.nullable(z.string())),
  replies: z.optional(z.number()),
  agentId: z.string(),
  lead: z.string(),
  members: z.array(z.string()),
  title: z.string(),
  origin: ThreadOrigin,
  place: z.nullable(Place),
  readOnly: z.boolean(),
  continueUrl: z.nullable(z.string()),
  waiting: z.boolean(),
  waitingFor: z.optional(z.nullable(z.string())),
  activeTurn: z.nullable(z.string()),
  turns: z.array(BotTurn),
  ends: z.array(BotEnd),
  sends: z.optional(z.array(z.object({ agentId: z.string(), at: Timestamp }))),
  preview: z.string(),
  archivedAt: z.nullable(Timestamp),
  archived: z.boolean(),
  savedChat: z.optional(z.boolean()),
  startedBy: z.nullable(z.string()),
  status: z.nullable(ThreadStatus),
  seenAt: z.nullable(Timestamp),
  source: ThreadSource,
  progress: z.nullable(Progress),
  createdAt: Timestamp,
  updatedAt: Timestamp,
})
export type Thread = z.infer<typeof Thread>

export const ThreadWithMessages = z.extend(Thread, { messages: z.array(ChatMessage), tasks: z.optional(z.array(Thread)) })
export type ThreadWithMessages = z.infer<typeof ThreadWithMessages>


const People = z.array(z.email().check(z.maxLength(254), z.toLowerCase())).check(z.maxLength(20))

export const ReplyTarget = z.object({ kind: z.enum(['message', 'app']), id: z.string().check(z.minLength(1), z.maxLength(200)) })
export type ReplyTarget = z.infer<typeof ReplyTarget>
export type ReplyTo =
  | { kind: 'message'; id: string; name: string; text: string; agentId?: string }
  | { kind: 'app'; id: string; name: string; builder?: string }

export const SendChat = z.object({
  trigger: z.enum(['submit-message', 'regenerate-message']),
  message: z.optional(ChatMessage),
  messageId: z.optional(z.string()),
  people: z.optional(People),
  replyTo: z.optional(ReplyTarget),
  typedAfter: z.optional(z.string().check(z.maxLength(200))),
  edited: z.optional(z.object({ ask: z.string().check(z.maxLength(200)), draft: z.string().check(z.maxLength(8000)) })),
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
  coder: z.optional(z.enum(CODERS)),
  kind: z.enum(['read', 'change', 'delete', 'other']),
  label: z.string(),
  past: z.string(),
  input: z.optional(z.string()),
  output: z.optional(z.string()),
  error: z.optional(z.string()),
  ms: z.number(),
  at: z.optional(z.number()),
  status: z.enum(['running', 'done', 'failed', 'blocked', 'asked', 'stopped']),
})
export type ToolCall = z.infer<typeof ToolCall>

export const Work = z.object({ calls: z.array(ToolCall), ms: z.number(), error: z.optional(z.string()) })
export type Work = z.infer<typeof Work>

// What a step that is being written uses, for its icon: a tool, the app it belongs to, or the coder it hands work to.
export type StepUse = Partial<Pick<ToolCall, 'tool' | 'connectionId' | 'coder'>>
export type TurnStatus = { text: string } & StepUse

export const ToolProgress = z.looseObject({ tool: z.optional(z.string()), name: z.optional(z.string()), label: z.optional(z.string()) })
export type ToolProgress = z.infer<typeof ToolProgress>

export { BOT_HOME, MAX_HOME_DEPTH, fileInHome } from './home.ts'
export const UPLOADS = `${BOT_HOME}/uploads`
export const MAX_FILE_BYTES = 100 << 20
export const uploadWait = (bytes: number): number => Math.min(15 * 60_000, 30_000 + bytes / 20)
export const PLAYABLE: Record<string, string> = { ...VIDEO_TYPES, mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac' }
export const MAX_FILES = 10

// `background` also stops the turn that reads what the bot's own work brought back.
export const StopThread = z.object({ agentId: z.optional(z.string()), commands: z.optional(z.literal('true')), background: z.optional(z.literal('true')) })
export type StopThread = z.infer<typeof StopThread>

export const UploadFile = z.object({
  name: z.string().check(z.minLength(1), z.maxLength(255)),
  type: z.optional(z.string().check(z.maxLength(100))),
})
export type UploadFile = z.infer<typeof UploadFile>

export const DeleteThread = z.nullish(z.object({ uploads: z.optional(z.array(z.string().check(z.maxLength(1024))).check(z.maxLength(MAX_FILES))) }))
export type DeleteThread = z.infer<typeof DeleteThread>

export const ReadFile = z.object({ path: z.string().check(z.minLength(1), z.maxLength(1024)), message: z.optional(z.string().check(z.maxLength(200))) })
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

export { BARE_PATH } from './home.ts'
const MAX_PATHS = 50

export function homePathsIn(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(BARE_PATH), (match) => match[0]).filter((path) => fileInHome(path) !== undefined))].slice(0, MAX_PATHS)
}


export const SettleMainChat = z.object({ lastMessageId: z.string().check(z.minLength(1), z.maxLength(120)) })
export const UpdateThread = z.object({ seen: z.optional(z.literal(true)) })
export type UpdateThread = z.infer<typeof UpdateThread>

export const TURN = 'x-openhut-turn'

export const TurnParams = z.object({ id: z.string(), turnId: z.string() })
export const ReadTurn = z.object({ offset: z.optional(z.string().check(z.regex(/^(-1|\d{1,9})$/))), live: z.optional(z.enum(['long-poll'])), cursor: z.optional(z.string()) })
export type ReadTurn = z.infer<typeof ReadTurn>

export const ReadHistory = z.object({ before: z.optional(z.string().check(z.maxLength(100))) })
export const GetThread = z.object({ messages: z.optional(z.enum(['true', 'false'])) })
export type GetThread = z.infer<typeof GetThread>

export const ListThreads = z.object({ agentId: z.optional(z.string()), archived: z.optional(z.enum(['true', 'false'])) })
export type ListThreads = z.infer<typeof ListThreads>


