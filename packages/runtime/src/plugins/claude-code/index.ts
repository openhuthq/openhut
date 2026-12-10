import * as z from 'zod'
import type { Coder } from '@openhut/common/agents/agent.ts'
import type { AgentCtx } from '../../core/agent.ts'
import { defineAsk, definePlugin, type Plugin } from '../../core/plugin.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { settings } from '../../server/platform/settings.ts'

type Spec = {
  id: Coder; name: string; plan: string; does: string; command: string; npm: string
  connected: () => boolean; env: (ctx: AgentCtx) => Record<string, string>; guide: string
}

const STEER = (command: string, short: string) => `- When the person names it, use it, even for a small edit. Otherwise hand it code work and do small text edits yourself.
- You lead. Write the brief to a file in the repo (the repo, the goal, how to check it's done, whether to build) and keep it until the work ships: show the person what it says when they ask. One task per session.
- Start it in tmux so people can watch and type into it from your computer. The Stop hook touches a file each time it finishes a turn, so you know when to look:
  tmux new -d -s ${short}-<topic> -c <repo> "${command} --settings '{\\"hooks\\":{\\"Stop\\":[{\\"hooks\\":[{\\"type\\":\\"command\\",\\"command\\":\\"touch /tmp/${short}-<topic>.done\\"}]}]}}'"
  rm -f /tmp/${short}-<topic>.done; tmux send-keys -t ${short}-<topic> "Read <brief file> and do what it says." Enter
- Wait for it: for i in $(seq 1 50); do [ -f /tmp/${short}-<topic>.done ] && break; sleep 5; done. Then read its screen with tmux capture-pane -p -t ${short}-<topic>. If it isn't done when the loop ends, rm the file before each new message, check again, or schedule a routine to wake you for long work. You only see it when you check: never say you're watching it.
- Answer its questions yourself when you can; ask the person only for decisions that are theirs.
- Post each step with update_thread while it works, so the person sees progress without asking. Say exactly what you saw on its screen; don't guess what it did.
- No tmux on your computer? Use the one-shot form below and report what it did.
- Read the diff before you call it done, then push or open the PR the usual way.`

// One plugin per coding agent: its skill, its line in the prompt, its sign-in env, and an ask to turn it on.
export function coderPlugin(spec: Spec): Plugin {
  const ask = `use_${spec.name.toLowerCase().replace(/\W+/g, '_')}`
  const install = `command -v ${spec.command} >/dev/null || npm i -g --prefix ~/.local ${spec.npm}`
  return definePlugin({
    name: spec.name.toLowerCase().replace(/\W+/g, '-'),
    skill: {
      description: `Hand ${spec.does} to ${spec.name} on your computer and steer it in tmux while people watch.`,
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
  guide: `${STEER('claude --dangerously-skip-permissions', 'cc')}
- Quick one-shot: claude -p "<brief>".`,
})
