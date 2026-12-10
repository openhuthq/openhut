import * as z from 'zod'
import type { Coder } from '@openhut/common/agents/agent.ts'
import type { AgentCtx } from '../../core/agent.ts'
import { defineAsk, definePlugin, defineTool, type Plugin } from '../../core/plugin.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { settings } from '../../server/platform/settings.ts'
import { startRun, waitRun } from './run.ts'

const chatOf = (origin: unknown): string | undefined => typeof origin === 'object' && origin !== null && 'chat_id' in origin && typeof origin.chat_id === 'string' ? origin.chat_id : undefined

type Spec = {
  id: Coder; name: string; plan: string; does: string; command: string; npm: string; run: (x: { brief: string; session?: string }) => string
  connected: () => boolean; env: (ctx: AgentCtx) => Record<string, string>; guide: string
}

export function STEER(tool: string): string {
  return `- When the person names it, use it, even for a small edit. Otherwise hand it code work and do small text edits yourself.
- You lead. Hand it work with ${tool}_run: the repo folder, a short title people will see, and a brief (the goal, how to check it's done, whether to build). The chat shows its plan, steps and files as it works, so don't narrate them.
- ${tool}_run waits up to 20 minutes and returns what it did. If it's still working, call ${tool}_wait with the run id. For a follow-up in the same session, call ${tool}_run again with resume set to the earlier run id.
- Answer its questions yourself when you can; ask the person only for decisions that are theirs.
- Read the diff before you call it done, then push or open the PR the usual way.`
}

// One plugin per coding agent: its skill, its line in the prompt, its sign-in env, and an ask to turn it on.
export function coderPlugin(spec: Spec): Plugin {
  const ask = `use_${spec.name.toLowerCase().replace(/\W+/g, '_')}`
  const install = `command -v ${spec.command} >/dev/null || npm i -g --prefix ~/.local ${spec.npm}`
  const tool = spec.name.toLowerCase().replace(/\W+/g, '_')
  const off = async (agentId: string): Promise<string | undefined> => {
    const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', agentId).executeTakeFirstOrThrow()
    return coders.includes(spec.id) ? undefined : `${spec.name} is off for you. Ask to turn it on with ${ask}.`
  }
  return definePlugin({
    name: spec.name.toLowerCase().replace(/\W+/g, '-'),
    skill: {
      description: `Hand ${spec.does} to ${spec.name} on your computer; the chat shows its plan, steps and files as it works.`,
      guide: `${spec.name} (${spec.command}) runs on your computer on your team's ${spec.plan}, signed in through OpenHut: no keys, no login.
If it isn't installed yet: ${install}. It lands in ~/.local/bin; use that path if ${spec.command} isn't found.
${spec.guide}`,
    },
    asks: {
      [ask]: defineAsk({
        input: z.object({}),
        tool: `Ask your owner to turn on ${spec.name}, so you can hand it ${spec.does}. Only when a task in this chat needs it.`,
        title: () => `Turn on ${spec.name}`,
        run: async ({ actor, ask: { agentId } }) => {
          if (!spec.connected()) throw new HttpError(409, `Connect your ${spec.plan} in Settings › Models first.`)
          const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', agentId).executeTakeFirstOrThrow()
          await agentService.update({ actor, id: agentId, patch: { coders: [...coders as Coder[], spec.id] } })
          return `${spec.name} is on. Read openhut-${spec.name.toLowerCase().replace(/\W+/g, '-')} and start.`
        },
      }),
    },
    tools: {
      [`${tool}_run`]: defineTool({
        description: `Hand a task to ${spec.name} on your computer and wait for it (up to 20 minutes). Returns what it did and a run id.`,
        input: {
          repo: z.string().min(1).describe('The repo folder on your computer, like ~/openhut.'),
          title: z.string().min(1).max(80).describe('What it is doing, in plain words people see, like "Wire the checklist into the composer".'),
          brief: z.string().min(1).max(20_000).describe('The goal, how to check it is done, and whether to build.'),
          resume: z.string().optional().describe('An earlier run id, to continue that session with this brief.'),
        },
        run: async (input, { agent, origin }) => (await off(agent.id)) ?? await startRun({ agentId: agent.id, threadId: chatOf(origin), coder: spec.id, command: (x) => `export PATH="$HOME/.local/bin:$PATH"; ${install}; ${spec.run(x)}`, ...input }),
      }),
      [`${tool}_wait`]: defineTool({
        description: `Keep following a ${spec.name} run that is still working, for up to 20 more minutes.`,
        input: { id: z.string().min(1) },
        run: async ({ id }, { agent, origin }) => (await off(agent.id)) ?? await waitRun({ agentId: agent.id, threadId: chatOf(origin), coder: spec.id, id }),
      }),
    },
    agent: (ctx) => {
      const at = ctx.agent.coders.indexOf(spec.id)
      if (at < 0) return { instructions: spec.connected() ? `${spec.name} is off for you. When a task needs ${spec.does}, ask to turn it on with ${ask}.` : '' }
      const preferred = at === 0 && ctx.agent.coders.length > 1 ? ' (your preferred one for code)' : ''
      return { instructions: `${spec.name}${preferred}: hand it ${spec.does}. Read openhut-${spec.name.toLowerCase().replace(/\W+/g, '-')} first.`, secrets: spec.env(ctx) }
    },
  })
}

export const claudeCode = coderPlugin({
  id: 'claude', name: 'Claude Code', plan: 'Claude seat', does: 'code work', command: 'claude', npm: '@anthropic-ai/claude-code',
  connected: () => !!settings.seatToken(),
  env: ({ gateway, token }) => ({ ANTHROPIC_BASE_URL: `${gateway}/u/anthropic`, ANTHROPIC_AUTH_TOKEN: token, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }),
  run: ({ brief, session }) => `claude -p ${brief} --output-format stream-json --verbose --dangerously-skip-permissions${session ? ` --resume ${session}` : ''}`,
  guide: STEER('claude_code'),
})
