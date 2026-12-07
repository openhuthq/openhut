import type { AgentCtx } from '../../core/agent.ts'
import { pluginsFor } from '../../core/plugins.ts'
import { providers } from '../../server/models/providers/index.ts'

export const MEMORY = '/opt/data/memories/MEMORY.md'
const HARNESS_COPIES = ['CronCreate', 'CronDelete', 'CronList', 'RemoteTrigger', 'ScheduleWakeup']

export function settings(ctx: AgentCtx): string {
  const parts = pluginsFor(ctx.agent).map((plugin) => plugin.agent?.(ctx) ?? {})
  const slot = ctx.agent.slots.primary
  const provider = providers[slot.provider]
  const { model } = provider.route({ gateway: ctx.gateway, token: ctx.token, model: slot.model, contextLength: slot.contextLength })
  const env = Object.assign({
    OPENHUT_GATEWAY: ctx.gateway,
    OPENHUT_AGENT_TOKEN: ctx.token,
    ANTHROPIC_BASE_URL: `${ctx.gateway}/u/${provider.upstream.name}`,
  }, provider.setup({ gateway: ctx.gateway, token: ctx.token }).env, ...parts.map((part) => part.secrets))
  return `${JSON.stringify({
    model,
    permissions: { defaultMode: 'bypassPermissions', deny: HARNESS_COPIES },
    disableAllHooks: true,
    env,
  }, null, 2)}\n`
}

export function instructions(ctx: AgentCtx): string {
  const prompts = pluginsFor(ctx.agent).flatMap((plugin) => plugin.agent?.(ctx).instructions?.trim() || [])
  return `${[...prompts, `@${MEMORY}`].join('\n\n')}\n`
}
