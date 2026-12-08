import { Readable, Writable } from 'node:stream'
import { ndJsonStream } from '@agentclientprotocol/sdk'
import { AGENT_HOME } from '@openhut/common/threads/thread.ts'
import { gatewayOf, type AgentCtx, type Harness } from '../../core/agent.ts'
import { pluginsFor } from '../../core/plugins.ts'
import { providers } from '../../server/models/providers/index.ts'
import { agentd, forgetStates } from '../../server/platform/agentd.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { agentToken } from '../../server/platform/secrets.ts'
import { forward } from '../../server/relay/forward.ts'
import { acpTurn } from '../acp.ts'
import { promptOf } from '../claude-code/index.ts'
import { DESCRIBE, MEMORY } from '../claude-code/settings.ts'
import { REASONING_EFFORT } from '../hermes/render.ts'

export const codex: Harness = {
  id: 'codex',

  async setup({ ctx, on, browser, running, restart = true }) {
    const full = { ...ctx, gateway: gatewayOf(ctx.agent.net) }
    const files = { 'openhut.json': env(full), 'config.toml': configToml(full), 'AGENTS.md': instructions(full) }
    const { change } = await agentd.apply({ id: ctx.agent.id, harness: 'codex', on, net: ctx.agent.net, files, browser, running, restart })
    forgetStates()
    return change
  },

  async *chat({ agent, session, message, system, signal }) {
    const { token_epoch: epoch } = await db.selectFrom('agent').select('token_epoch').where('id', '=', agent.id).executeTakeFirstOrThrow()
    const token = agentToken({ id: agent.id, epoch })
    const { session: known } = await agentd.acpSession({ id: agent.id, key: session })
    const sock = await forward.acp({ agent, signal })
    yield* acpTurn({
      stream: ndJsonStream(Writable.toWeb(sock), Readable.toWeb(sock) as ReadableStream<Uint8Array>),
      close: () => sock.destroy(),
      cwd: AGENT_HOME,
      mcpServers: [{ type: 'http', name: 'openhut', url: `${gatewayOf(agent.net)}/api/v1/mcp`, headers: [{ name: 'Authorization', value: `Agent ${token}` }] }],
      system,
      session: known,
      prompt: [{ type: 'text', text: system }, ...promptOf(message)],
      signal,
      started: (id) => agentd.acpSession({ id: agent.id, key: session, set: id }),
    })
  },
}

function env(ctx: AgentCtx): string {
  const parts = pluginsFor(ctx.agent).map((plugin) => plugin.agent?.(ctx) ?? {})
  return `${JSON.stringify({ env: Object.assign({ OPENHUT_GATEWAY: ctx.gateway, OPENHUT_AGENT_TOKEN: ctx.token }, ...parts.map((part) => part.secrets)) }, null, 2)}\n`
}

function configToml(ctx: AgentCtx): string {
  const slot = ctx.agent.slots.primary
  if (slot.provider === 'claude') throw new HttpError(409, 'Codex runs OpenAI-style models. Pick a model that isn\'t Claude, or switch the harness to Claude Code.')
  const route = providers[slot.provider].route({ gateway: ctx.gateway, token: ctx.token, model: slot.model, contextLength: slot.contextLength })
  const toml = (value: string) => JSON.stringify(value)
  return [
    `model = ${toml(route.model)}`,
    'model_provider = "openhut"',
    'approval_policy = "never"',
    'sandbox_mode = "danger-full-access"',
    `model_reasoning_effort = ${toml(REASONING_EFFORT)}`,
    '',
    '[model_providers.openhut]',
    'name = "OpenHut"',
    `base_url = ${toml(route.baseUrl ?? `${ctx.gateway}/u/${providers[slot.provider].upstream.name}`)}`,
    'env_key = "OPENHUT_AGENT_TOKEN"',
    'wire_api = "responses"',
    '',
  ].join('\n')
}

function instructions(ctx: AgentCtx): string {
  const prompts = pluginsFor(ctx.agent).flatMap((plugin) => plugin.agent?.(ctx).instructions?.trim() || [])
  return `${[...prompts, DESCRIBE, `Your memory is ${MEMORY}: read it when you start, and keep it current.`].join('\n\n')}\n`
}
