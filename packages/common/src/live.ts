import * as z from 'zod/mini'
import type { AgentHealth, AgentStatus } from './agents/agent.ts'
import type { Subagent } from './agents/subagent.ts'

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
export type AgentLive = { state: 'idle' | 'starting' | 'thinking' | 'working' | 'replying'; step?: string; turnId?: string; answering?: string[]; agentId?: string }
export type LivePresence = { type: 'presence'; thread: string; people: LivePerson[]; agent: AgentLive }
export type LiveError = { type: 'error'; thread?: string; message: string }
export type LiveThreadBoard = { id: string; agent: AgentLive; typing: Omit<LivePerson, 'state'>[] }
export type LiveAgentBoard = { id: string; activity: 'idle' | 'working' | 'waiting'; status: AgentStatus; asleep?: boolean; health: AgentHealth | null; threads: LiveThreadBoard[]; subagents: Subagent[] }
export type LiveAgents = { type: 'agents'; agents: LiveAgentBoard[] }
export type LiveDown = LivePresence | LiveError | LiveAgents
