import * as z from 'zod'
import type { Coder } from '@openhut/common/agents/agent.ts'
import type { AgentCtx } from '../../core/agent.ts'
import { defineAsk, definePlugin, type Plugin } from '../../core/plugin.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { settings } from '../../server/platform/settings.ts'
import { addCli, askOf, quoted } from '../delegate/run.ts'

type Spec = {
  id: Coder; name: string; plan: string; does: string; command: string; npm: string; example: string
  line: (x: { args: string[]; session: string; resume: boolean }) => string
  connected: () => boolean; env: (ctx: AgentCtx) => Record<string, string>; tip?: string
}

// One plugin per coding agent: its line in the prompt, its sign-in env, how delegate starts it, and an ask to turn it on.
export function coderPlugin(spec: Spec): Plugin {
  const ask = askOf(spec.name)
  return definePlugin({
    name: spec.name.toLowerCase().replace(/\W+/g, '-'),
    skill: { description: `Turn on ${spec.name}, which you run with delegate.`, guide: `${spec.name} runs through delegate: read openhut-delegate. If it's off for you, ask to turn it on with ${ask}.` },
    start: () => addCli({ id: spec.id, install: `command -v ${spec.command} >/dev/null || npm i -g --prefix ~/.local ${spec.npm}`, line: spec.line }),
    asks: {
      [ask]: defineAsk({
        input: z.object({}),
        tool: `Ask your owner to turn on ${spec.name}, so you can hand it ${spec.does}. Only when a task in this chat needs it.`,
        title: () => `Turn on ${spec.name}`,
        run: async ({ actor, ask: { agentId } }) => {
          if (!spec.connected()) throw new HttpError(409, `Connect your ${spec.plan} in Settings › Models first.`)
          const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', agentId).executeTakeFirstOrThrow()
          await agentService.update({ actor, id: agentId, patch: { coders: [...coders as Coder[], spec.id] } })
          return `${spec.name} is on. Hand it work with delegate; read openhut-delegate first.`
        },
      }),
    },
    agent: (ctx) => {
      const at = ctx.agent.coders.indexOf(spec.id)
      if (at < 0) return { instructions: spec.connected() ? `${spec.name} is off for you. When a task needs ${spec.does}, ask to turn it on with ${ask}.` : '' }
      const preferred = at === 0 && ctx.agent.coders.length > 1 ? ' (your preferred one for code)' : ''
      return { instructions: `${spec.name}${preferred}: hand it ${spec.does} with delegate, args like ${spec.example}. Read openhut-delegate first.${spec.tip ? ` ${spec.tip}` : ''}`, secrets: spec.env(ctx) }
    },
  })
}

const own = (args: string[], drop: Record<string, number>): string[] => {
  const kept: string[] = []
  for (let at = 0; at < args.length; at++) {
    const skip = drop[args[at]!]
    if (skip === undefined) kept.push(args[at]!)
    else at += skip
  }
  return kept
}

export const claudeLine = ({ args, session, resume }: { args: string[]; session: string; resume: boolean }): string => {
  const kept = own(args, { '-p': 0, '--print': 0, '--verbose': 0, '--dangerously-skip-permissions': 0, '--output-format': 1, '--session-id': 1, '--resume': 1, '-r': 1, '--continue': 0, '-c': 0 })
  return `claude -p ${kept.map(quoted).join(' ')} --output-format stream-json --verbose --dangerously-skip-permissions ${resume ? '--resume' : '--session-id'} ${session}`
}

export const claudeCode = coderPlugin({
  id: 'claude', name: 'Claude Code', plan: 'Claude seat', does: 'code work', command: 'claude', npm: '@anthropic-ai/claude-code', line: claudeLine,
  example: '["claude", "-p", "Fix the failing checkout test and run the tests"]',
  connected: () => !!settings.seatToken(),
  env: ({ gateway, token }) => ({ ANTHROPIC_BASE_URL: `${gateway}/u/anthropic`, ANTHROPIC_AUTH_TOKEN: token, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }),
})
