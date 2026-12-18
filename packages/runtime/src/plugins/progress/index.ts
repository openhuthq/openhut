import * as z from 'zod'
import { ProgressState } from '@openhut/common/threads/progress.ts'
import { definePlugin, defineTool, TargetAgent } from '../../core/plugin.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { activity } from '../chat/activity.ts'
import { prWatch } from './prs.ts'
import { progressService } from './service.ts'

const STEPS = z.array(z.object({ text: z.string().trim().min(1).max(120), done: z.boolean() })).max(12).describe('The plan as a short checklist people see beside the thread, in order, each step a few plain words. Send the whole list every time, ticking steps off as you finish them.')

export const PROGRESS_PROMPT = `## Progress

Work in a thread that takes more than a quick answer gets progress there. Call update_thread when you start it (state working), give it steps when it has several and tick them off as you go, set needs_you with waiting_on when you need someone and owner to the person you wait on, and done when it finishes. The checklist shows as a card at the end of the thread. The main chat shows delegated work in Threads. Everyone on the team sees every thread's progress on the Work board; list_work shows it to you, and list_work with since shows what the team did lately.

OpenHut links a pull request or Linear issue you open through its tools to the thread you're in, and watches pull requests: an open one puts the thread In review, and merged or closed puts it Done. If one is still unlinked, pass its URL as pr or issue to update_thread.`

export const progress = definePlugin({
  name: 'progress',
  start: () => prWatch.start(),
  skill: { description: 'Use when you start, finish or get stuck on work in a thread: set its state and steps, link pull requests and issues, and see the team\'s work and what it did lately.', guide: PROGRESS_PROMPT },
  connectorResult: async ({ agentId, threadId, kind, tool, args, text }) => {
    if (kind === 'github' && /create_pull_request/.test(tool)) return progressService.opened({ agentId, threadId, text })
    if (kind === 'github' && /merge_pull_request/.test(tool)) return progressService.merged({ agentId, args })
    if (kind === 'github' && /pull_request/.test(tool)) return progressService.prRead({ agentId, text })
    if (kind === 'linear' && /issue/.test(tool)) return progressService.issued({ agentId, threadId, tool, text })
    return undefined
  },
  tools: {
    update_thread: defineTool({
      description: 'Set this thread\'s state (working, needs you, done), what it waits on, its steps, and its pull request or Linear issue.',
      input: {
        state: z.enum(['working', 'needs_you', 'done']).optional(),
        waiting_on: z.string().max(300).optional().describe('Who or what you wait on, like "Mo to approve the Postgres key".'),
        owner: z.string().max(200).optional().describe('The teammate who owns this work, by name or email, like "Mo". With needs_you, the person you wait on. An empty string clears it.'),
        title: z.string().trim().min(1).max(120).optional().describe('Plain words people understand, like "Fix the Safari login redirect".'),
        steps: STEPS.optional(),
        pr: z.string().max(300).optional().describe('The pull request\'s URL, like https://github.com/acme/app/pull/42.'),
        issue: z.string().max(300).optional().describe('A Linear issue\'s URL, like https://linear.app/acme/issue/AP-123.'),
      },
      run: async (input, { agent, origin }) => {
        if ((await threadService.turnOf({ agentId: agent.id, origin }))?.threadId === agent.id) return 'The main chat shows delegated work in Threads. Set progress inside a thread.'
        return progressService.update({ agentId: agent.id, origin, ...input })
      },
    }),
    list_work: defineTool({
      description: 'List the team\'s open threads with whose they are and their state, or pass since to see what got done, posted or run lately.',
      input: {
        state: z.enum(ProgressState.options).optional(),
        agent: TargetAgent.optional().describe('One agent\'s name, yours too, to see only its work.'),
        since: z.string().max(40).optional().describe('ISO time, like 2026-12-01T08:00:00+01:00: what each agent posted, its finished routine and webhook runs, and where its threads moved since then, newest first.'),
      },
      run: ({ since, ...input }, { agent }) => since ? activity({ agentId: agent.id, since, name: input.agent }) : progressService.list({ agentId: agent.id, ...input }),
    }),
  },
})
