import * as z from 'zod/mini'
import type { BotHealth, BotStatus } from './bots/bot.ts'
import type { StepUse } from './threads/thread.ts'

export const LIVE_BEAT_MS = 60_000
export const LiveEvent = z.object({ object: z.literal('event'), type: z.string(), data: z.object({ object: z.string(), id: z.string() }) })
export type LiveEvent = z.infer<typeof LiveEvent>

export const LIVE_TYPING_MS = 5_000

const ThreadId = z.string().check(z.minLength(1), z.maxLength(100))
export const LiveUp = z.union([
  z.object({ type: z.enum(['join', 'leave']), thread: ThreadId }),
  z.object({ type: z.literal('typing'), thread: ThreadId, on: z.boolean() }),
])
export type LiveUp = z.infer<typeof LiveUp>

export type LivePerson = { id: string; name: string; email: string; state: 'viewing' | 'typing' }
export type BotLive = { state: 'idle' | 'starting' | 'thinking' | 'working' | 'replying'; step?: string; use?: StepUse; startedAt?: string; work?: string; turnId?: string; answering?: string[]; agentId?: string }
export type LivePresence = { type: 'presence'; thread: string; people: LivePerson[]; agent: BotLive }
export type LiveError = { type: 'error'; thread?: string; message: string }
export type LiveThreadBoard = { startedAt?: string; taskId?: string; id: string; agent: BotLive; typing: Omit<LivePerson, 'state'>[] }
export type LiveBotBoard = { waiting?: boolean; id: string; activity: 'idle' | 'working' | 'waiting'; status: BotStatus; asleep?: boolean; health: BotHealth | null; threads: LiveThreadBoard[] }
export type LiveBots = { type: 'agents'; agents: LiveBotBoard[] }
export type LiveDown = LivePresence | LiveError | LiveBots
