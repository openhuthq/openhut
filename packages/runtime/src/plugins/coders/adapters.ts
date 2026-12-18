import { CODER_LOOK, type Coder } from '@openhut/common/agents/agent.ts'
import type { Adapter } from './adapter.ts'
import { claude } from './claude.ts'
import { codex } from './codex.ts'
import { gemini } from './gemini.ts'

export const adapters: Record<Coder, Adapter> = { claude, codex, gemini }

export const nameOf = (coder: Coder): string => CODER_LOOK[coder].name
