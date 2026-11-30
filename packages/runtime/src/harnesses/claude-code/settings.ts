import type { AgentCtx } from '../../core/agent.ts'
import { plugins } from '../../core/plugins.ts'
import { claude } from '../../server/models/providers/claude.ts'

export const MEMORY = '/opt/data/memories/MEMORY.md'
const DEFAULT_MODEL = 'sonnet'

export function settings(ctx: AgentCtx): string {
  const parts = plugins().map((plugin) => plugin.agent?.(ctx) ?? {})
  const slot = ctx.agent.slots.primary
  const env = Object.assign({
    OPENHUT_GATEWAY: ctx.gateway,
    OPENHUT_AGENT_TOKEN: ctx.token,
    ...claude.harnessEnv({ gateway: ctx.gateway, token: ctx.token }),
  }, ...parts.map((part) => part.secrets))
  return `${JSON.stringify({
    model: slot.provider === 'claude' ? slot.model : DEFAULT_MODEL,
    permissions: { defaultMode: 'bypassPermissions' },
    disableAllHooks: true,
    env,
  }, null, 2)}\n`
}

export function instructions(ctx: AgentCtx): string {
  const prompts = plugins().flatMap((plugin) => plugin.agent?.(ctx).instructions?.trim() || [])
  return `${[...prompts, `@${MEMORY}`].join('\n\n')}\n`
}
