import * as z from 'zod/mini'

const ComputerName = z.string().check(z.trim(), z.minLength(1), z.maxLength(60))

export const Computer = z.object({
  object: z.literal('computer'), id: z.string(), name: z.string(),
  cpus: z.nullable(z.number()), memoryGb: z.nullable(z.number()), createdAt: z.string(), lastUsedAt: z.nullable(z.string()),
  state: z.enum(['connected', 'updating', 'offline', 'full', 'outdated']),
})
export const ConnectCommand = z.object({ command: z.string() })
export const JoinComputer = z.object({
  code: z.string().check(z.regex(/^ohc_[\w-]{16,64}$/)), key: z.string().check(z.maxLength(80)), name: ComputerName,
  cpus: z.int().check(z.minimum(1), z.maximum(4096)), memoryGb: z.int().check(z.minimum(1), z.maximum(65_536)),
})
export const UpdateComputer = z.object({ name: ComputerName })
export type Computer = z.infer<typeof Computer>
export type ConnectCommand = z.infer<typeof ConnectCommand>
export type JoinComputer = z.infer<typeof JoinComputer>
