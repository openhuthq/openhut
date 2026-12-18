import * as z from 'zod/mini'
import { Timestamp, atLeastOneField } from '../api.ts'
import { DEFAULT_EFFORT, Effort, ModelKey } from '../models/provider.ts'

// The coding agents an agent may steer, preferred first.
export const CODERS = ['claude', 'codex', 'gemini'] as const
export const Coders = z.array(z.enum(CODERS)).check(z.maxLength(CODERS.length))
export type Coder = (typeof CODERS)[number]
export const CODER_LOOK: Record<Coder, { name: string; glyph: 'anthropic' | 'openai' | 'gemini'; tint?: string }> = {
  claude: { name: 'Claude Code', glyph: 'anthropic', tint: '#d97757' },
  codex: { name: 'Codex', glyph: 'openai' },
  gemini: { name: 'Gemini', glyph: 'gemini' },
}
export const isCoder = (value: unknown): value is Coder => CODERS.includes(value as Coder)

export const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}]/gu

export const AgentStatus = z.enum(['running', 'paused', 'stopped', 'missing'])
export type AgentStatus = z.infer<typeof AgentStatus>

export const AgentHealth = z.enum(['answering', 'starting', 'not_answering', 'no_seat', 'setup_failed'])
export type AgentHealth = z.infer<typeof AgentHealth>

export const Wanted = z.enum(['running', 'stopped'])
export type Wanted = z.infer<typeof Wanted>

export const SSH_ADDRESS = /^([a-z_][\w-]*)@([a-z0-9][a-z0-9.-]*)(?::(\d{1,5}))?$/i


export const Agent = z.object({
  id: z.string(),
  object: z.literal('agent'),
  name: z.string(),
  ownerId: z.string(),
  ownerName: z.string(),
  model: ModelKey,
  modelName: z._default(z.nullable(z.string()), null),
  effort: z._default(Effort, DEFAULT_EFFORT),
  wanted: Wanted,
  asleep: z._default(z.boolean(), false),
  ssh: z._default(z.nullable(z.string()), null),
  status: AgentStatus,
  health: z.nullable(AgentHealth),
  healthDetail: z.string(),
  summary: z.string(),
  about: z._default(z.string(), ''),
  profile: z._default(z.nullable(z.string()), null),
  featured: z._default(z.boolean(), false),
  discordUserId: z._default(z.nullable(z.string()), null),
  net: z.number(),
  instructions: z.string(),
  soul: z._default(z.string(), ''),
  codeExecution: z.boolean(),
  browser: z.boolean(),
  coders: z._default(Coders, []),
  face: z._default(z.nullable(z.string()), null),
  canEdit: z.boolean(),
  changedBy: z._default(z.nullable(z.string()), null),
  shared: z._default(z.boolean(), false),
  people: z._default(z.array(z.string()), []),
  sidebars: z._default(z.array(z.string()), []),
  inSidebar: z._default(z.boolean(), true),
  owner: z._default(z.nullable(z.string()), null),
  canManage: z._default(z.boolean(), true),
  applying: z._default(z.boolean(), false),
  applyError: z._default(z.nullable(z.string()), null),
  autoArchiveDays: z._default(z.nullable(z.number()), 1),
  createdAt: Timestamp,
  activeAt: z.optional(z.string()),
})
export type Agent = z.infer<typeof Agent>

const AgentName = z.string().check(z.minLength(1), z.maxLength(40))
export const SUMMARY_MAX = 200
export const Summary = z.string().check(z.maxLength(SUMMARY_MAX))
const StoredSummary = z.pipe(z.string(), z.transform((text: string) => text.slice(0, SUMMARY_MAX)))
const Face = z.string().check(z.maxLength(60_000))
const AutoArchiveDays = z.nullable(z.int().check(z.minimum(1), z.maximum(365)))
const Emails = z.array(z.email().check(z.maxLength(320), z.toLowerCase())).check(z.maxLength(200))

export const CreateAgent = z.object({
  name: AgentName,
  instructions: z.optional(z.string().check(z.maxLength(20_000))),
  model: z.optional(ModelKey),
  effort: z.optional(Effort),
  face: z.optional(Face),
  shared: z.optional(z.boolean()),
  people: z.optional(Emails),
  sidebars: z.optional(Emails),
  summary: z.optional(Summary),
  profile: z.optional(z.string().check(z.maxLength(40))),
})
export type CreateAgent = z.infer<typeof CreateAgent>

export const UpdateAgentFields = {
  awake: z.optional(z.literal(true)),
  name: z.optional(AgentName),
  instructions: z.optional(z.string().check(z.maxLength(20_000))),
  soul: z.optional(z.string().check(z.maxLength(20_000))),
  model: z.optional(ModelKey),
  effort: z.optional(Effort),
  wanted: z.optional(Wanted),
  ssh: z.optional(z.nullable(z.string().check(z.maxLength(200), z.regex(SSH_ADDRESS)))),
  codeExecution: z.optional(z.boolean()),
  browser: z.optional(z.boolean()),
  coders: z.optional(Coders),
  face: z.optional(Face),
  shared: z.optional(z.boolean()),
  people: z.optional(Emails),
  sidebars: z.optional(Emails),
  autoArchiveDays: z.optional(AutoArchiveDays),
  summary: z.optional(Summary),
  featured: z.optional(z.boolean()),
}
export const UpdateAgent = z.object(UpdateAgentFields).check(atLeastOneField)
export type UpdateAgent = z.infer<typeof UpdateAgent>

export const Grant = z.object({
  id: z.string(),
  object: z.literal('grant'),
  agentId: z.string(),
  connectionId: z.string(),
  createdAt: Timestamp,
})
export type Grant = z.infer<typeof Grant>

export const CreateGrant = z.object({ agentId: z.string().check(z.maxLength(40)), connectionId: z.string().check(z.maxLength(40)) })
export type CreateGrant = z.infer<typeof CreateGrant>

export const ListGrants = z.object({ agentId: z.optional(z.string()), connectionId: z.optional(z.string()) })
export type ListGrants = z.infer<typeof ListGrants>


export const AgentRecord = z.object({
  name: AgentName,
  instructions: z.string().check(z.maxLength(20_000)),
  soul: z._default(z.string().check(z.maxLength(20_000)), ''),
  face: z._default(z.nullable(Face), null),
  autoArchiveDays: z._default(AutoArchiveDays, 1),
  summary: z.optional(StoredSummary),
  profile: z.optional(z.string().check(z.maxLength(40))),
  featured: z._default(z.boolean(), false),
  createdAt: z.string(),
})
export type AgentRecord = z.infer<typeof AgentRecord>

export const ControlRecord = z.object({
  model: ModelKey,
  codeExecution: z.boolean(),
  browser: z.boolean(),
  coders: z._default(Coders, []),
  grants: z.array(z.object({ connection: z.string(), at: z.string() })),
  people: z._default(z.array(z.string()), []),
  sidebars: z._default(z.array(z.string()), []),
})
export type ControlRecord = z.infer<typeof ControlRecord>

// Who can open an agent: everyone on its team when shared, otherwise its owner and the people picked.
// ponytail: a runtime older than this one that rewrites the control record drops people/sidebars (zod strips them), so "only people I pick" falls back to "only you", never wider.
export type Access = { owner: string; shared: boolean; people: readonly string[]; sidebars: readonly string[] }

export function canUse(access: Access, email: string): boolean {
  return email === access.owner || access.shared || access.people.includes(email)
}

// Whose sidebar it sits in: picked people, or for a team agent the people added to sidebars (nobody listed means everyone).
export function inSidebar(access: Access, email: string): boolean {
  if (email === access.owner) return true
  if (!access.shared) return access.people.includes(email)
  return access.sidebars.length === 0 || access.sidebars.includes(email)
}
