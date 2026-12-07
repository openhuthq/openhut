import type { ProviderId } from '@openhut/common/models/provider.ts'
import { claude } from './claude.ts'
import { codex } from './codex.ts'
import { compatible } from './compatible.ts'
import { openai } from './openai.ts'
import { credits, openrouter } from './openrouter.ts'
import type { Provider } from './shared.ts'

export type { ListedModel, Provider, Route, Setup } from './shared.ts'

const FAST_NAME = /\b(mini|nano|flash|haiku|lite|small|fast)\b/i

export const providers: Record<ProviderId, Provider> = { claude, codex, openrouter, openai, compatible, credits }

export function tierOf(id: string): 'big' | 'fast' {
  return FAST_NAME.test(id) ? 'fast' : 'big'
}
