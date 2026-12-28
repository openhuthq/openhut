import * as z from 'zod/mini'
import { Timestamp } from './api.ts'
import { Face } from './bots/bot.ts'
import { ConnectionKind } from './connections/connection.ts'

export const TeamTemplate = z.object({
  id: z.string(),
  object: z.literal('template'),
  name: z.string(),
  face: z.nullable(z.string()),
  summary: z.string(),
  instructions: z.string(),
  connections: z.array(ConnectionKind),
  sharedBy: z.string(),
  canRemove: z.boolean(),
  createdAt: Timestamp,
})
export type TeamTemplate = z.infer<typeof TeamTemplate>

export const ShareTemplate = z.object({ agent: z.string().check(z.maxLength(60)), face: z.optional(Face) })
export type ShareTemplate = z.infer<typeof ShareTemplate>
