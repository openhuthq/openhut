import * as z from 'zod'
import { isCoder, type Coder } from '@openhut/common/agents/agent.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { ask } from '../../core/asks.ts'
import { AskDescription, definePlugin, defineTool } from '../../core/plugin.ts'
import type { GatewayAgent } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { askOf } from '../coders/index.ts'
import { nameOf } from '../coders/adapters.ts'
import { delegations } from '../delegations/service.ts'
import { teammate } from '../hut/ask.ts'

const GUIDE = `delegate hands a piece of work to a thread that reports back to the chat you're in.
- to "thread": a thread you run yourself, with the brief as its first message.
- to "claude", "codex" or "gemini": Claude Code, Codex or Gemini works on your computer in cwd, the folder it works in. args adds its own command-line flags, like ["--model", "opus"]. It works in a thread of its own, shown as a card under your reply as it goes. When the person names one, use it, even for a small edit. Read the diff before you call it done.
- Claude Code and Codex can use your connected apps themselves, with your permissions: name the app in the brief instead of pasting what's in it. They can't use your other OpenHut tools, and Gemini has neither.
- to a teammate's name (Hut only): that agent leads the thread, as the person you're talking to. Never also tag them: that sends the work twice. If the person can't use that agent, say who owns it.
- It returns at once. Don't wait, sleep or poll: tell the person it's started and end your turn. You get a message here when it answers or finishes.
- id checks one. id with message steers it (a run carries on in its session). Keep planning, implementation, review and merge for one task in its original thread. For follow-ups like "implement it" or "merge it", use that task’s id and message. If you are already in that task’s thread, continue here. If the target is unclear, ask which task. id with stop: true stops it.
- A new brief to "claude", "codex" or "gemini" from a thread that already has a run carries on that run, in the same session and folder. Pass fresh: true for unrelated work.
- Never start claude, codex or gemini in the terminal: only delegate shows its work.
- If a run made a page, publish it with publish_artifact and run set to its thread id, so the page shows in that thread.`

async function offFor({ agent, coder, origin }: { agent: GatewayAgent; coder: Coder; origin: unknown }): Promise<string | undefined> {
  const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', agent.id).executeTakeFirstOrThrow()
  if (coders.includes(coder)) return undefined
  const asked = await ask({ kind: askOf(coder), input: {}, description: `Turn on ${nameOf(coder)} so it can take code work`, agent, origin })
  return `${nameOf(coder)} is off for you, so OpenHut asked to turn it on. ${asked} Once it's on, call delegate again.`
}

const flagsOf = ({ coder, args }: { coder: Coder; args: string[] }): string[] => args[0] === coder ? args.slice(1) : args

const TITLE_CHARS = 40

export const delegate = definePlugin({
  name: 'delegate',
  skill: { description: 'Hand a piece of work to a thread, Claude Code, Codex, Gemini or a teammate, and check, steer or stop it.', guide: GUIDE },
  tools: {
    delegate: defineTool({
      description: 'Start a thread for a piece of work (to: "thread" runs it yourself, "claude", "codex" or "gemini" for code, or a teammate\'s name), or pass an id to check, steer or stop one.',
      input: {
        to: z.string().min(1).max(60).optional().describe('"thread", "claude", "codex", "gemini" or a teammate\'s name. Needed to start one.'),
        brief: z.string().min(1).max(4000).optional().describe('The goal, how to check it\'s done and the facts it needs: it can\'t see your chat.'),
        title: z.string().trim().min(1).max(TITLE_CHARS).optional().describe(`Needed to start one: a short name, 2 to 4 words, at most ${TITLE_CHARS} characters, like "Thread search". Reuse the same title for the same task.`),
        cwd: z.string().max(500).optional().describe('For claude, codex or gemini: the folder it works in, like ~/openhut.'),
        args: z.array(z.string().max(2000)).max(50).optional().describe('For claude, codex or gemini: its own command-line flags, like ["--model", "opus"].'),
        id: z.string().max(60).optional().describe('A thread (th_…) you started, to check, steer or stop it.'),
        message: z.string().min(1).max(4000).optional().describe('With id: more instructions for it.'),
        stop: z.boolean().optional().describe('With id: stop it.'),
        fresh: z.boolean().optional().describe('Start separate work even if this chat has a thread with the same title or a previous coder session.'),
        description: AskDescription.optional(),
      },
      run: async ({ to, brief, title, cwd, args = [], id, message, stop, fresh }, { agent, origin }) => {
        const threadId = await threadService.callerThread({ agentId: agent.id, origin })
        if (id) return stop ? delegations.stop({ agentId: agent.id, id }) : delegations.steer({ parentId: threadId, agentId: agent.id, id, message })
        if (!to || !brief || !title) return 'To start one, send to ("thread", "claude", "codex", "gemini" or a teammate\'s name), a short title and brief. To check one, send its id.'
        const where = to.trim().toLowerCase()
        if (isCoder(where)) {
          if (!cwd) return 'Give cwd, the folder it works in.'
          const carried = fresh ? undefined : await delegations.carryOn({ agentId: agent.id, parentId: threadId, coder: where, brief })
          return carried ?? await offFor({ agent, coder: where, origin }) ?? delegations.run({ agentId: agent.id, parentId: threadId, coder: where, brief, title, cwd, flags: flagsOf({ coder: where, args }) })
        }
        if (where === 'thread') {
          if (!fresh) {
            const matches = await delegations.matchingThread({ parentId: threadId, leadId: agent.id, title })
            if (matches.length > 1) return 'Several threads have that title. Check the intended thread and send its id with message.'
            if (matches[0]) return delegations.steer({ agentId: agent.id, parentId: threadId, id: matches[0], message: brief })
          }
          const started = await delegations.start({ agentId: agent.id, parentId: threadId, leadId: agent.id, brief, title })
          return `Started "${started.title}" (${started.id}). It reports back here after each of its turns. Don't wait or poll: end your turn.`
        }
        if (agent.profile !== EGGHEAD.profile) return `Only Hut hands work to teammates. Use to "thread" and do it yourself, or tell the person to ask ${to} directly.`
        const helper = await teammate({ from: agent.id, name: to, asker: (await threadService.turnOf({ agentId: agent.id, origin }))?.asker })
        if (typeof helper === 'string') return helper
        const started = await delegations.start({ agentId: agent.id, parentId: threadId, leadId: helper.id, brief, title })
        return `Gave "${started.title}" (${started.id}) to ${helper.name}. Its reply comes back here. Don't tag @${helper.name}: that sends it a second time. Tell the person in one short line, then end your turn.`
      },
    }),
  },
})
