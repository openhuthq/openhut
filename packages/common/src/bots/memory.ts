import * as z from 'zod/mini'

export const MEMORY_LIMIT = 3600
export const MEMORY_FULL = 0.8

export const Memory = z.object({
  id: z.string(),
  object: z.literal('memory'),
  agentId: z.string(),
  entries: z.array(z.string()),
  used: z.number(),
  limit: z.number(),
})
export type Memory = z.infer<typeof Memory>

export const UpdateMemory = z.object({ entries: z.array(z.string().check(z.maxLength(MEMORY_LIMIT))).check(z.maxLength(200)) })
export type UpdateMemory = z.infer<typeof UpdateMemory>

export function memoryLength(entries: string[]): number {
  return [...entries.join('\n')].length
}
