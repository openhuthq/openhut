import * as z from 'zod'
import { isCoder, type Coder } from '@openhut/common/bots/bot.ts'
import { ask } from '../../core/asks.ts'
import { AskDescription, definePlugin, defineTool } from '../../core/plugin.ts'
import type { GatewayBot } from '../../server/bots/bot-service.ts'
import { db } from '../../server/platform/db.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { askOf } from '../coders/index.ts'
import { nameOf } from '../coders/adapters.ts'
import { delegations } from '../delegations/service.ts'

const DM_RULES = `## Your DM and its threads

Answer quick questions here in the DM. When a task needs several steps, a coder, or an approval, start a thread under the request: read the openhut-delegate skill, then call delegate with to "thread". Keep progress and questions there. If the person follows up on that task, use its existing thread. If you're unsure which task they mean, ask. Keep the DM between you and the person. Invite other bots into a thread by tagging them. They can tag each other there. You remain responsible for approvals.`

const GUIDE = `delegate starts a thread under the message you're answering, or a coder inside a thread.
- to "thread": from the DM, opens a thread on the person's message. You carry on with the work there, so reply [SILENT] in the DM.
- to "claude", "codex" or "gemini": Claude Code, Codex or Gemini works on your computer in cwd, the folder it works in. args adds its own command-line flags, like ["--model", "opus"]. It shows as a card in your thread as it goes. When the person names one, use it, even for a small edit. Read the diff before you call it done.
- Claude Code and Codex can use your connected apps themselves, with your permissions: name the app in the brief instead of pasting what's in it. They can't use your other OpenHut tools, and Gemini has neither.
- It returns at once. Don't wait, sleep or poll: end your turn. A coder's result reaches you in the thread that started it.
- id checks one. id with message sends more instructions to it (a run carries on in its session). Keep planning, implementation, review and merge for one task in its original thread. For follow-ups like "implement it" or "merge it", use that task's id and message; list_work shows your threads. If you are already in that task's thread, continue here. If the target is unclear, ask which task. id with stop: true stops it.
- A new brief to "claude", "codex" or "gemini" from a thread that already has a run carries on that run, in the same session and folder. Pass fresh: true for unrelated work.
- Never start claude, codex or gemini in the terminal: only delegate shows its work.
- If a run made a page, publish it with publish_artifact and run set to its thread id, so the page shows in that thread.`

async function offFor({ bot, coder, origin }: { bot: GatewayBot; coder: Coder; origin: unknown }): Promise<string | undefined> {
  const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', bot.id).executeTakeFirstOrThrow()
  if (coders.includes(coder)) return undefined
  const asked = await ask({ kind: askOf(coder), input: {}, description: `Turn on ${nameOf(coder)} so it can take code work`, bot, origin })
  return `${nameOf(coder)} is off for you, so OpenHut asked to turn it on. ${asked} Once it's on, call delegate again.`
}

const flagsOf = ({ coder, args }: { coder: Coder; args: string[] }): string[] => args[0] === coder ? args.slice(1) : args

const TITLE_CHARS = 40

export const delegate = definePlugin({
  name: 'delegate',
  skill: { description: 'Start a thread for a task, hand work to Claude Code, Codex or Gemini, and check, steer or stop it.', guide: GUIDE },
  bot: () => ({ instructions: DM_RULES }),
  tools: {
    delegate: defineTool({
      description: 'Start a thread under the message you\'re answering (to: "thread"), start a coder ("claude", "codex" or "gemini"), or pass an id to check, steer or stop one.',
      input: {
        to: z.string().min(1).max(60).optional().describe('"thread", "claude", "codex" or "gemini". Needed to start one.'),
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
      run: async ({ to, brief, title, cwd, args = [], id, message, stop, fresh }, { bot, origin }) => {
        const here = await threadService.callerThread({ botId: bot.id, origin })
        if (id) return stop ? delegations.stop({ botId: bot.id, id }) : delegations.steer({ botId: bot.id, id, message })
        if (!to || !brief || !title) return 'To start one, send to ("thread", "claude", "codex" or "gemini"), a short title and brief. To check one, send its id.'
        const where = to.trim().toLowerCase()
        const inDm = here === bot.id
        if (isCoder(where)) {
          if (!cwd) return 'Give cwd, the folder it works in.'
          const carried = fresh || inDm ? undefined : await delegations.carryOn({ botId: bot.id, parentId: here, coder: where, brief })
          if (carried) return carried
          const off = await offFor({ bot, coder: where, origin })
          if (off) return off
          const parentId = inDm ? await threadService.threadFor({ botId: bot.id, origin, title }) : here
          const since = new Date()
          const started = await delegations.run({ botId: bot.id, parentId, coder: where, brief, title, cwd, flags: flagsOf({ coder: where, args }) })
          const card = inDm && await delegations.startedSince({ parentId, since })
          if (card) await threadService.add({ threadId: parentId, messages: [{ id: threadService.inboundId({ threadId: parentId, at: since, ref: 'run' }), role: 'assistant', parts: [{ type: 'text', text: `${nameOf(where)} is on it.` }, card] }] })
          return inDm ? `${started}\nIt runs in thread ${parentId}, under the person's message. Reply [SILENT] here.` : started
        }
        if (where !== 'thread') return `delegate can't hand work to ${to}. Tag @${to} in your reply to hand it over.`
        if (!inDm) return 'You\'re already in a thread. Do the work here.'
        const from = await threadService.turnOf({ botId: bot.id, origin })
        const started = await threadService.threadFor({ botId: bot.id, origin, title })
        await delegations.steer({ botId: bot.id, id: started, from, message: `You moved this request from the DM into this thread. Do the work here: ${brief}` })
        return `Started thread ${started} under the person's message, and you're working on it there. Reply [SILENT] here.`
      },
    }),
  },
})
