import * as z from 'zod/mini'
import { Timestamp } from '../api.ts'
import { CODERS } from '../bots/bot.ts'

export const Delegation = z.object({
  id: z.string(),
  object: z.literal('delegation'),
  activeWork: z.optional(z.boolean()),
  to: z.enum(CODERS),
  title: z.string(),
  lead: z.string(),
  state: z.enum(['needs', 'blocked', 'working', 'review', 'done']),
  steps: z.optional(z.object({ done: z.number(), total: z.number(), now: z.nullable(z.string()) })),
  updatedAt: Timestamp,
})
export type Delegation = z.infer<typeof Delegation>

// `call` is the step of the reply that started it, or `<step>/<n>` when a script did.
export const StartedRun = z.object({ id: z.string(), coder: z.enum(CODERS), title: z.string(), call: z.optional(z.string()) })
export type StartedRun = z.infer<typeof StartedRun>

// A snapshot of published checks, independent of any running coder session.
export const CheckTarget = z.object({
  repo: z.string().check(z.maxLength(140), z.regex(/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/)),
  sha: z.string().check(z.regex(/^[\da-f]{40}$/i)),
})
export const CheckReport = z.object({
  ...CheckTarget.shape,
  name: z.enum(['Strix', 'Decepticon']),
  checkedAt: Timestamp,
  partial: z.boolean(),
  runs: z.array(z.object({
    id: z.int().check(z.positive()),
    publisher: z.string().check(z.maxLength(100)),
    state: z.string().check(z.maxLength(40), z.regex(/^[a-z_]+$/)),
  })).check(z.maxLength(20)),
})
export type CheckReport = z.infer<typeof CheckReport>
