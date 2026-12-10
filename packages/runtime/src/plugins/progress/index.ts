import * as z from 'zod'
import { ProgressState } from '@openhut/common/threads/progress.ts'
import { definePlugin, defineTool, TargetAgent } from '../../core/plugin.ts'
import { prWatch } from './prs.ts'
import { progressService } from './service.ts'

const STEPS = z.array(z.object({ text: z.string().trim().min(1).max(120), done: z.boolean() })).max(12).describe('The plan as a short checklist people see beside the thread, in order, each step a few plain words. Send the whole list every time, ticking steps off as you finish them.')

export const PROGRESS_PROMPT = `## Progress

Work someone asks for that takes more than a quick answer gets progress in the chat it's asked in, a thread or your main chat. Call update_thread there when you start it (state working), give it steps when it has several and tick them off as you go, set needs_you with waiting_on when you need someone and owner to the person you wait on, and done when it finishes. In your main chat it works the same: the checklist shows above the composer there, and the next work you start replaces it. Everyone on the team sees every thread's progress on the Work board; list_work shows it to you.

OpenHut links a pull request or Linear issue you open through its tools to the thread you're in, and watches pull requests: an open one puts the thread In review, and merged or closed puts it Done. If one is still unlinked, pass its URL as pr or issue to update_thread.`

export const progress = definePlugin({
  name: 'progress',
  start: () => prWatch.start(),
  skill: { description: 'Use when you start, finish or get stuck on work someone asked for, in a thread or your main chat: set the thread\'s state and steps, link pull requests and issues, and see the team\'s work.', guide: PROGRESS_PROMPT },
  connectorResult: async ({ agentId, kind, tool, args, text }) => {
    if (kind === 'github' && /create_pull_request/.test(tool)) return progressService.opened({ agentId, text })
    if (kind === 'github' && /merge_pull_request/.test(tool)) return progressService.merged({ agentId, args })
    if (kind === 'github' && /pull_request/.test(tool)) return progressService.prRead({ agentId, text })
    if (kind === 'linear' && /issue/.test(tool)) return progressService.issued({ agentId, tool, text })
    return undefined
  },
  tools: {
    update_thread: defineTool({
      description: 'Set the progress of the chat you\'re in, a thread or your main chat: its state, title, steps, a pull request you opened for it or a Linear issue that belongs to it. needs_you needs waiting_on. Only a pull request puts a thread In review.',
      input: {
        state: z.enum(['working', 'needs_you', 'done']).optional(),
        waiting_on: z.string().max(300).optional().describe('Who or what you wait on, like "Mo to approve the Postgres key".'),
        owner: z.string().max(200).optional().describe('The teammate who owns this work, by name or email, like "Mo". With needs_you, the person you wait on. An empty string clears it.'),
        title: z.string().trim().min(1).max(120).optional().describe('Plain words people understand, like "Fix the Safari login redirect".'),
        steps: STEPS.optional(),
        pr: z.string().max(300).optional().describe('The pull request\'s URL, like https://github.com/acme/app/pull/42.'),
        issue: z.string().max(300).optional().describe('A Linear issue\'s URL, like https://linear.app/acme/issue/AP-123.'),
      },
      run: (input, { agent, origin }) => progressService.update({ agentId: agent.id, origin, ...input }),
    }),
    list_work: defineTool({
      description: 'List the team\'s open work, every agent\'s threads with progress, one line each with whose it is, most recently changed first. Pass agent (a name, yours too) to see one agent\'s, and state to see one state, like done.',
      input: { state: z.enum(ProgressState.options).optional(), agent: TargetAgent.optional() },
      run: (input, { agent }) => progressService.list({ agentId: agent.id, ...input }),
    }),
  },
})
