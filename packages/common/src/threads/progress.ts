import * as z from 'zod/mini'

export const ProgressState = z.enum(['working', 'needs_you', 'blocked', 'in_review', 'done'])
export type ProgressState = z.infer<typeof ProgressState>

export const PrState = z.enum(['open', 'merged', 'closed', 'gone'])
export type PrState = z.infer<typeof PrState>

export const Checks = z.nullable(z.enum(['passing', 'failing', 'pending']))
export type Checks = z.infer<typeof Checks>

export const Step = z.object({ text: z.string(), done: z.boolean() })
export type Step = z.infer<typeof Step>

export const Link = z.object({
  url: z.string(), kind: z.enum(['pr', 'issue']), label: z.string(), title: z.nullable(z.string()), state: z.nullable(z.string()), checks: Checks, at: z.optional(z.string()),
})
export type Link = z.infer<typeof Link>

export const Progress = z.object({ state: ProgressState, waitingOn: z.nullable(z.string()), owner: z.nullable(z.string()), steps: z.array(Step), links: z.array(Link), at: z.optional(z.string()) })
export type Progress = z.infer<typeof Progress>
