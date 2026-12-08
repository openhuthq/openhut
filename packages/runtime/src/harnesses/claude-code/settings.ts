import type { AgentCtx } from '../../core/agent.ts'
import { pluginsFor } from '../../core/plugins.ts'
import { providers } from '../../server/models/providers/index.ts'
import { REASONING_EFFORT } from '../hermes/render.ts'

export const MEMORY = '/opt/data/memories/MEMORY.md'
// ponytail: Claude Code's own tools can't be made to require it, so the prompt asks; OpenHut's tools already require one.
export const DESCRIBE = 'Give every Bash and Task call a description: one short sentence for your owner, starting with a verb, like "Run the runtime tests". It is the line they see for that step.'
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
    effortLevel: REASONING_EFFORT,
    env,
  }, null, 2)}\n`
}

export function instructions(ctx: AgentCtx): string {
  const prompts = pluginsFor(ctx.agent).flatMap((plugin) => plugin.agent?.(ctx).instructions?.trim() || [])
  return `${[...prompts, DESCRIBE, `@${MEMORY}`].join('\n\n')}\n`
}
