import * as z from 'zod'
import { isCoder, type Coder } from '@openhut/common/bots/bot.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { ask } from '../../core/asks.ts'
import { AskDescription, definePlugin, defineTool } from '../../core/plugin.ts'
import type { GatewayBot } from '../../server/bots/bot-service.ts'
import { db } from '../../server/platform/db.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { askOf } from '../coders/index.ts'
import { nameOf } from '../coders/adapters.ts'
import { delegations } from '../delegations/service.ts'
import { checkText, readChecks } from './checks.ts'

const DM_RULES = `## One conversation

Answer in the current conversation. For longer work call update_thread here: the person sees the current step, so answer once, when there is a result. When coding help is needed, delegate directly to the coder once. Take responsibility for approvals. Continue the same task for corrections. If several tasks match, ask which one. A private follow-up about an external conversation is not permission to publish there.`

const GUIDE = `Use delegate to read an existing GitHub check or start one worker on the task you own.
- For "strix" or "decepticon", send only to, repo (OWNER/REPO) and sha (full commit SHA). For a GitHub push, use the event's after field. This returns published GitHub checks immediately. Report the publisher, status and link. A matching job name alone does not verify the publisher. Missing or skipped checks never mean a scan passed. This lookup never starts a scan.

For coding work, choose a worker.
- to "claude", "codex" or "gemini": Claude Code, Codex or Gemini works on your computer in cwd, the folder it works in. args adds its own command-line flags, like ["--model", "opus"]. Your reply shows every step it takes as it happens, so don't repeat them. When the person names one, use it, even for a small edit. Read the diff before you call it done.
- Claude Code and Codex can use your connections themselves, with your permissions: name the connection in the brief instead of pasting what's in it. They can't use your other OpenHut tools, and Gemini has neither.
- It returns at once. Don't wait, sleep or poll: end your turn. For work from your chat the result comes back to that chat: review it, then tell the person. Channel work stays in its original conversation.
- id checks one. id with message sends more instructions to it (a run carries on in its session). Keep planning, implementation, review and merge for one task in its original thread. For follow-ups like "implement it" or "merge it", use that task's id and message; list_work shows the ids of recent ones. If you are already in that task's thread, continue here. If the target is unclear, ask which task. id with stop: true stops it.
- A new brief to "claude", "codex" or "gemini" from a thread with a run from the last day carries on that run, in the same session and folder. Pass fresh: true for unrelated work.
- Never start claude, codex or gemini in the terminal: only delegate shows its work.
- If a run made a page, publish it with publish_artifact and run set to its thread id, so the page shows in that thread.`

async function offFor({ bot, coder, origin }: { bot: GatewayBot; coder: Coder; origin: unknown }): Promise<string | undefined> {
  const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', bot.id).executeTakeFirstOrThrow()
  if (coders.includes(coder)) return undefined
  const asked = await ask({ kind: askOf(coder), input: {}, description: 'So it can write and run code for you', bot, origin })
  return `${nameOf(coder)} is off for you, so OpenHut asked to turn it on. ${asked} Once it's on, call delegate again.`
}

const flagsOf = ({ coder, args }: { coder: Coder; args: string[] }): string[] => args[0] === coder ? args.slice(1) : args

const TITLE_CHARS = 40

export const delegate = definePlugin({
  name: 'delegate',
  skill: { description: 'Delegate to Claude Code, Codex or Gemini, or read Strix and Decepticon checks on a GitHub commit.', guide: GUIDE },
  bot: () => ({ instructions: DM_RULES }),
  tools: {
    delegate: defineTool({
      description: 'Read existing GitHub checks ("strix" or "decepticon"), start a coder ("claude", "codex" or "gemini"), or check, steer or stop a coder by id.',
      input: {
        to: z.string().min(1).max(60).optional().describe('"claude", "codex" or "gemini" for coding. "strix" or "decepticon" for read-only GitHub checks.'),
        repo: z.string().max(140).optional().describe('For strix or decepticon, the GitHub repository as OWNER/REPO.'),
        sha: z.string().max(40).optional().describe('For strix or decepticon, the full GitHub commit SHA.'),
        brief: z.string().min(1).max(4000).optional().describe('The goal, how to check it\'s done and the facts it needs: it can\'t see this chat.'),
        title: z.string().trim().min(1).max(TITLE_CHARS).optional().describe(`Needed to start one: a short name, 2 to 4 words, at most ${TITLE_CHARS} characters, like "Thread search".`),
        cwd: z.string().max(500).optional().describe('For claude, codex or gemini: the folder it works in, like ~/openhut.'),
        args: z.array(z.string().max(2000)).max(50).optional().describe('For claude, codex or gemini: its own command-line flags, like ["--model", "opus"].'),
        id: z.string().max(60).optional().describe('One of your threads (th_…), to check, steer or stop it.'),
        message: z.string().min(1).max(4000).optional().describe('With id: more instructions for it.'),
        stop: z.boolean().optional().describe('With id: stop it.'),
        fresh: z.boolean().optional().describe('Start a new coder session even if this thread already has one.'),
        description: AskDescription.optional(),
      },
      run: async ({ to, repo, sha, brief, title, cwd, args = [], id, message, stop, fresh }, { bot, origin, call }) => {
        const here = await threadService.callerThread({ botId: bot.id, origin })
        const turn = await threadService.turnOf({ botId: bot.id, origin })
        if (turn?.privateTask) {
          if (!turn.taskId) return 'Several tasks were selected. Ask which task to work on first.'
          const target = await threadService.whereOf(turn.taskId)
          if (target.place) return 'Keep the external conversation read-only. Answer privately here.'
          if (id && !await db.selectFrom('delegation').select('thread_id').where('parent_id', '=', turn.taskId).where('thread_id', '=', id).executeTakeFirst()) return 'That worker is outside the selected task.'
        }
        const onStart = (run: StartedRun) => turn?.start?.({ ...run, call })
        const where = to?.trim().toLowerCase()
        if (where === 'strix' || where === 'decepticon') {
          if (!repo || !sha || id || message || stop || fresh || cwd || args.length || brief || title) return 'For read-only GitHub checks, send only to, repo (OWNER/REPO) and sha (full commit SHA). This does not start a scan.'
          const report = await readChecks({ botId: bot.id, to: where, repo, sha })
          if (typeof report === 'string') return report
          if (turn) {
            turn.checks ??= new Map()
            turn.checks.set(`${where}:${repo.toLowerCase()}:${sha.toLowerCase()}`, report)
          }
          return checkText(report)
        }
        if (repo || sha) return 'Use repo and sha with to "strix" or "decepticon" to read GitHub checks.'
        if (id && stop) return delegations.stop({ botId: bot.id, id })
        if (id) return delegations.steer({ botId: bot.id, id, message, person: turn?.person, privateDraft: turn?.privateTask, origin, onStart })
        if (!where || !brief || !title) return 'To start one, send to ("claude", "codex" or "gemini"), a short title and brief. To check one, send its id.'
        const inDm = here === bot.id
        if (isCoder(where)) {
          if (!cwd) return 'Give cwd, the folder it works in.'
          const parentId = inDm ? await threadService.threadFor({ botId: bot.id, origin, title }) : here
          const carried = await delegations.carryOn({ botId: bot.id, parentId, fresh, person: turn?.person, privateDraft: turn?.privateTask, coder: where, brief, onStart })
          if (carried) return carried
          const off = await offFor({ bot, coder: where, origin })
          if (off) return off
          return delegations.run({ botId: bot.id, parentId, privateDraft: turn?.privateTask, coder: where, brief, title, cwd, flags: flagsOf({ coder: where, args }), onStart })
        }
        if (where !== 'thread') return `delegate can't hand work to ${to}. Tag @${to} in your reply to hand it over.`
        if (!inDm) return 'You\'re already in a thread. Do the work here.'
        const task = await threadService.threadFor({ botId: bot.id, origin, title })
        return `Task ${task} is attached to this message. Continue the work here. Use update_thread for progress or delegate directly to a coder.`
      },
    }),
  },
})
