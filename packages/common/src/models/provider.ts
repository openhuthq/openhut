import * as z from 'zod/mini'
import { Timestamp, atLeastOneField } from '../api.ts'

export const ProviderId = z.enum(['claude', 'codex', 'antigravity', 'openrouter', 'openai', 'compatible'])
export type ProviderId = z.infer<typeof ProviderId>

export const EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
export const Effort = z.enum(EFFORTS)
export type Effort = z.infer<typeof Effort>
export const DEFAULT_EFFORT: Effort = 'medium'
export const EFFORT_NAMES: Record<Effort, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh' }
export const reasons = (provider: ProviderId | undefined): boolean => provider === 'claude' || provider === 'codex' || provider === 'antigravity'

export const ProviderKind = z.enum(['subscription', 'key'])
export type ProviderKind = z.infer<typeof ProviderKind>

export const KEY_PATTERN = /^\S{8,400}$/
export const KEY_MESSAGE = 'That doesn’t look like a key. Paste the whole thing.'

export const PROVIDERS = [
  { id: 'claude', kind: 'subscription', name: 'Claude subscription', short: 'Claude', blurb: 'Pro or Max', keysAt: null, keyHint: null },
  { id: 'codex', kind: 'subscription', name: 'ChatGPT subscription', short: 'ChatGPT', blurb: 'Plus or Pro', keysAt: null, keyHint: null },
  { id: 'antigravity', kind: 'subscription', name: 'Google Antigravity', short: 'Antigravity', blurb: 'Google AI plan', keysAt: null, keyHint: null },
  { id: 'openrouter', kind: 'key', name: 'OpenRouter', short: 'OpenRouter', blurb: 'One key for hundreds of models', keysAt: 'openrouter.ai/keys', keyHint: 'sk-or-v1-…' },
  { id: 'openai', kind: 'key', name: 'OpenAI', short: 'OpenAI', blurb: 'GPT models with your OpenAI key', keysAt: 'platform.openai.com/api-keys', keyHint: 'sk-…' },
  { id: 'compatible', kind: 'key', name: 'OpenAI-compatible', short: 'OpenAI-compatible', blurb: 'Any API like xAI, Groq or your own server', keysAt: null, keyHint: null },
] as const satisfies readonly { id: ProviderId; kind: ProviderKind; name: string; short: string; blurb: string; keysAt: string | null; keyHint: string | null }[]

export const KEY_PROVIDERS = PROVIDERS.filter((info) => info.kind === 'key')

export type ProviderInfo = (typeof PROVIDERS)[number]

export const providerInfo = (id: ProviderId): ProviderInfo => PROVIDERS.find((each) => each.id === id) ?? PROVIDERS[0]

export const ModelKey = z.string().check(z.regex(/^(claude|codex|antigravity|openrouter|openai|compatible):\S{1,200}$/, 'Use provider:model, like claude:sonnet.'))
export type ModelKey = z.infer<typeof ModelKey>

export function splitModelKey(key: string): { provider: ProviderId; model: string } | undefined {
  const at = key.indexOf(':')
  const provider = ProviderId.safeParse(key.slice(0, at))
  return at > 0 && provider.success && key.length > at + 1 ? { provider: provider.data, model: key.slice(at + 1) } : undefined
}

export const modelKey = ({ provider, model }: { provider: ProviderId; model: string }): ModelKey => `${provider}:${model}`

export const ProviderModel = z.object({
  id: z.string(),
  name: z.string(),
  on: z.boolean(),
  default: z.optional(z.boolean()),
  tier: z.enum(['big', 'fast']),
  note: z.nullable(z.string()),
  contextLength: z.nullable(z.number()),
  inputPrice: z.nullable(z.number()),
  outputPrice: z.nullable(z.number()),
})
export type ProviderModel = z.infer<typeof ProviderModel>

export const Provider = z.object({
  id: ProviderId,
  object: z.literal('provider'),
  kind: ProviderKind,
  name: z.string(),
  connected: z.boolean(),
  keyHint: z.nullable(z.string()),
  baseUrl: z.nullable(z.string()),
  updatedAt: z.nullable(Timestamp),
  models: z.array(ProviderModel),
})
export type Provider = z.infer<typeof Provider>

export const DefaultModel = z.object({ model: z.nullable(z.string().check(z.maxLength(300))) })

export const UpdateProvider = z.object({
  baseUrl: z.optional(z.url({ protocol: /^https?$/, error: 'Enter the API base URL, like https://api.x.ai/v1.' }).check(z.maxLength(300))),
  apiKey: z.optional(z.string().check(z.regex(KEY_PATTERN, KEY_MESSAGE))),
  models: z.optional(z.array(z.object({ id: z.string().check(z.maxLength(200)), on: z.boolean() })).check(z.maxLength(2000))),
}).check(atLeastOneField)
export type UpdateProvider = z.infer<typeof UpdateProvider>

export const ProviderParams = z.object({ id: ProviderId })
export type ProviderParams = z.infer<typeof ProviderParams>

export const CreateAttempt = z.object({ failed: z.optional(z.enum(['refused', 'unreachable'])) })
export type CreateAttempt = z.infer<typeof CreateAttempt>

export const VOICE_PROVIDERS = ['codex', 'openrouter', 'openai'] as const satisfies readonly ProviderId[]
export const VoiceProviderId = z.enum(VOICE_PROVIDERS)
export type VoiceProviderId = z.infer<typeof VoiceProviderId>

export const Voice = z.object({
  object: z.literal('voice'),
  provider: z.nullable(VoiceProviderId),
  choices: z.array(z.object({ id: VoiceProviderId, name: z.string() })),
})
export type Voice = z.infer<typeof Voice>

export const UpdateVoice = z.object({ provider: z.nullable(VoiceProviderId) })
export type UpdateVoice = z.infer<typeof UpdateVoice>
