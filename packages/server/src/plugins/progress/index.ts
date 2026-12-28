import * as z from 'zod'
import { definePlugin, defineTool, TargetBot } from '../../core/plugin.ts'
import { activity } from '../chat/activity.ts'
import { prWatch } from './prs.ts'
import { progressService } from './service.ts'

const STEPS = z.array(z.object({ text: z.string().trim().min(1).max(120), done: z.boolean() })).max(12).describe('The plan as a short checklist people see while you work, in order, each step a few plain words. Send the whole list every time, ticking steps off as you finish them.')

export const PROGRESS_PROMPT = `## Progress

Work in a thread that takes more than a quick answer gets progress there. Call update_thread when you start it (state working), give it steps when it has several and tick them off as you go, use blocked with a short waiting_on reason for a failed check, unavailable computer or technical obstacle. Reserve needs_you for a specific decision or approval, after you asked for it with send_card or a tool that needs approval. When a follow-up answers or declines a request, update the original task immediately. Use done if the request was declined and no further action is required. Otherwise resume it or mark the remaining technical obstacle blocked. Never promise to continue work unless you actually start it. People see the current step under their message while you work, and nothing once you finish, so your final answer says what happened. In your chat, use this tool directly on the request. list_work shows what the team did lately.

OpenHut links a pull request or Linear issue you open through its tools to the thread you're in, and watches pull requests: you get a message here when they are merged or closed. If one is still unlinked, pass its URL as pr or issue to update_thread.`

export const progress = definePlugin({
  name: 'progress',
  start: () => prWatch.start(),
  skill: { description: 'Use when you start, finish or get stuck on work in a thread: set its state and steps, link pull requests and issues, and see what the team did lately.', guide: PROGRESS_PROMPT },
  connectorResult: async ({ botId, threadId, kind, tool, args, text }) => {
    if (kind === 'github' && /create_pull_request/.test(tool)) return progressService.opened({ botId, threadId, text })
    if (kind === 'github' && /merge_pull_request/.test(tool)) return progressService.merged({ botId, args })
    if (kind === 'github' && /pull_request/.test(tool)) return progressService.prRead({ botId, text })
    if (kind === 'linear' && /issue/.test(tool)) return progressService.issued({ botId, threadId, tool, text })
    return undefined
  },
  tools: {
    update_thread: defineTool({
      description: 'Set this thread\'s state (working, blocked, needs_you, done), what it waits on, its steps, and its pull request or Linear issue.',
      input: {
        state: z.enum(['working', 'blocked', 'needs_you', 'done']).optional(),
        waiting_on: z.string().max(300).optional().describe('Who or what you wait on, like "Mo to approve the Postgres key".'),
        title: z.string().trim().min(1).max(120).optional().describe('Plain words people understand, like "Fix the Safari login redirect".'),
        steps: STEPS.optional(),
        pr: z.string().max(300).optional().describe('The pull request\'s URL, like https://github.com/acme/app/pull/42.'),
        issue: z.string().max(300).optional().describe('A Linear issue\'s URL, like https://linear.app/acme/issue/AP-123.'),
      },
      run: async (input, { bot, origin }) => {
        return progressService.update({ botId: bot.id, origin, ...input })
      },
    }),
    list_work: defineTool({
      description: 'See what the team did lately: what each bot posted, its finished routine and webhook runs, and where its threads moved, newest first.',
      input: {
        agent: TargetBot.optional().describe('One bot\'s name, yours too, to see only its work.'),
        since: z.string().max(40).optional().describe('ISO time to look back to, like 2026-12-01T08:00:00+01:00. Without it, the last day.'),
      },
      run: ({ since, agent }, { bot }) => activity({ botId: bot.id, since, name: agent }),
    }),
  },
})
