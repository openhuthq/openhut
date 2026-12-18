import * as z from 'zod/mini'

const Tokens = z.object({ input: z.number(), output: z.number(), cached: z.number(), total: z.number() })

export const AgentUsage = z.object({
  id: z.string(), name: z.string(), used: z.number(), lifetime: z.number(), runtimeSeconds: z.nullable(z.number()),
  tokens: z.nullable(Tokens), aiCost: z.nullable(z.number()),
})
export type AgentUsage = z.infer<typeof AgentUsage>

export const CreditSummary = z.object({ granted: z.number(), used: z.number(), left: z.number(), over: z.number(), other: z.number(), weekUsd: z.nullable(z.number()) })
export type CreditSummary = z.infer<typeof CreditSummary>

export const Usage = z.object({ object: z.literal('usage'), agents: z.array(AgentUsage), credits: z.nullable(CreditSummary) })
export type Usage = z.infer<typeof Usage>
