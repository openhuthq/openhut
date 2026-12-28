import * as z from 'zod/mini'
import { Timestamp } from '../api.ts'

export const McpScope = z.enum(['read', 'deploy', 'chat', 'manage', 'apps', 'feedback', 'memory_read', 'memory_write', 'app_data'])
export type McpScope = z.infer<typeof McpScope>

export const McpRequest = z.object({
  object: z.literal('mcp_request'),
  name: z.string(),
  host: z.nullable(z.string()),
  scopes: z.array(McpScope),
})
export type McpRequest = z.infer<typeof McpRequest>

export const AnswerMcpRequest = z.object({
  query: z.string().check(z.minLength(1), z.maxLength(8000)),
  accept: z.boolean(),
  scopes: z.array(McpScope),
})
export type AnswerMcpRequest = z.infer<typeof AnswerMcpRequest>

export const McpAnswer = z.object({ object: z.literal('mcp_answer'), url: z.string() })
export type McpAnswer = z.infer<typeof McpAnswer>

export const McpApp = z.object({
  id: z.string(),
  object: z.literal('mcp_app'),
  name: z.string(),
  host: z.nullable(z.string()),
  device: z.nullable(z.string()),
  country: z.nullable(z.string()),
  ip: z.nullable(z.string()),
  scopes: z.array(McpScope),
  createdAt: Timestamp,
  lastUsedAt: z.nullable(Timestamp),
})
export type McpApp = z.infer<typeof McpApp>

export const McpFeedback = z.object({ feedback: z.boolean() })
export const McpApps = z.object({ object: z.literal('mcp_apps'), ...McpFeedback.shape, address: z.string(), data: z.array(McpApp) })
export type McpApps = z.infer<typeof McpApps>

export const UpdateMcpApp = z.object({ scopes: z.array(McpScope) })
export type UpdateMcpApp = z.infer<typeof UpdateMcpApp>
