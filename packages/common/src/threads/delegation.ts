import * as z from 'zod/mini'
import { Timestamp } from '../api.ts'
import { CODERS } from '../bots/bot.ts'

export const Delegation = z.object({
  id: z.string(),
  object: z.literal('delegation'),
  activeWork: z.optional(z.boolean()),
  to: z.enum(['thread', ...CODERS]),
  title: z.string(),
  lead: z.string(),
  state: z.enum(['needs', 'working', 'review', 'done']),
  steps: z.optional(z.object({ done: z.number(), total: z.number(), now: z.nullable(z.string()) })),
  updatedAt: Timestamp,
})
export type Delegation = z.infer<typeof Delegation>

export const StartedRun = z.object({ id: z.string(), coder: z.enum(CODERS), title: z.string() })
export type StartedRun = z.infer<typeof StartedRun>
