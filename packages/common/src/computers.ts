import * as z from 'zod/mini'

export const SSH_ADDRESS = /^([a-z_][\w-]*)@([a-z0-9][a-z0-9.-]*)(?::(\d{1,5}))?$/i

const ComputerName = z.string().check(z.trim(), z.minLength(1), z.maxLength(60))

export const Computer = z.object({
  object: z.literal('computer'), id: z.string(), name: z.string(), address: z.string(),
  cpus: z.nullable(z.number()), memoryGb: z.nullable(z.number()), createdAt: z.string(),
  lastUsedAt: z.nullable(z.string()), failedAt: z.nullable(z.string()), failedAgent: z.nullable(z.string()),
})
export type Computer = z.infer<typeof Computer>

export const ConnectComputer = z.object({ address: z.string().check(z.trim(), z.maxLength(200), z.regex(SSH_ADDRESS, 'Write the address like ubuntu@203.0.113.7.')) })
export const UpdateComputer = z.object({ name: ComputerName })
