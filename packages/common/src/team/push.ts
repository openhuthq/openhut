import * as z from 'zod/mini'

export const AgentPush = z.enum(['mine', 'off'])
export type AgentPush = z.infer<typeof AgentPush>

export const PushKind = z.enum(['mine', 'routines', 'work'])
export type PushKind = z.infer<typeof PushKind>

export const PushSettings = z.object({
  object: z.literal('push_settings'),
  on: z.boolean(),
  mine: z.boolean(),
  routines: z.boolean(),
  work: z.boolean(),
  agents: z.record(z.string(), AgentPush),
})
export type PushSettings = z.infer<typeof PushSettings>

export const UpdatePushSettings = z.object({
  on: z.optional(z.boolean()),
  mine: z.optional(z.boolean()),
  routines: z.optional(z.boolean()),
  work: z.optional(z.boolean()),
  agents: z.optional(z.record(z.string().check(z.maxLength(40)), z.nullable(AgentPush))),
})
export type UpdatePushSettings = z.infer<typeof UpdatePushSettings>

export const PushDevice = z.object({ token: z.string().check(z.regex(/^[0-9a-f]{64,200}$/i, 'Send the APNs device token in hex.')) })
export type PushDevice = z.infer<typeof PushDevice>
