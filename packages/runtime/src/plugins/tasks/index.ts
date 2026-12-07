import * as z from 'zod'
import { TaskState } from '@openhut/common/tasks.ts'
import { definePlugin, defineTool, TargetAgent } from '../../core/plugin.ts'
import { createTables } from './tables.ts'
import { taskController } from './routes.ts'
import { prWatch } from './prs.ts'
import { taskAsks } from './asks.ts'
import { taskService } from './service.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'

const ID = z.string().max(40).describe('The task\'s id, like tk_ab12cd34.')
const TITLE = z.string().trim().min(1).max(120).describe('Plain words people understand, like "Fix the Safari login redirect".')
const DETAILS = z.string().max(4000).describe('What done looks like, and anything worth knowing.')
const ISSUE = z.string().max(300).describe('A Linear issue\'s URL, like https://linear.app/acme/issue/AP-123.')
const STEPS = z.array(z.object({ text: z.string().trim().min(1).max(120), done: z.boolean() })).max(12).describe('The plan as a short checklist people see beside the thread, in order, each step a few plain words. Send the whole list every time, ticking steps off as you finish them.')
const PR = z.string().max(300).describe('The pull request\'s URL, like https://github.com/acme/app/pull/42.')

export const TASKS_PROMPT = `## Tasks

Before starting work that takes more than a quick answer, call list_tasks. Use the existing task or create one with state doing. Everyone on the team can see it. When the work has several steps, give it steps and tick them off with update_task as you go. Use update_task to mark it blocked with blocked_on when you need someone's help, done when it finishes, or canceled when it's no longer needed. Use a routine for a check at a set time.`

export const PR_NOTE = 'OpenHut links a pull request opened through its GitHub tools when you have one task in progress. If it is still unlinked, pass its URL as pr to update_task, or to create_task if needed. OpenHut watches linked pull requests and updates their task as they merge or close.'

export const ISSUE_NOTE = 'OpenHut links a Linear issue created through its tools when you have one task in progress. If it is still unlinked and belongs to a task, pass its URL as issue to update_task.'

export const tasks = definePlugin({
  name: 'tasks',
  migrate: createTables,
  routes: () => ({ '/api/tasks': taskController }),
  start: () => {
    void orgScope.each(() => taskService.closeFinished()).catch((err: unknown) => log.warn({ event: 'tasks.close_finished_failed', error: messageOf(err) }))
    prWatch.start()
    taskAsks.start()
  },
  skill: { description: 'Use before you start work someone asked for that takes more than a quick answer: find, create and update the team\'s tasks, and link pull requests and issues.', guide: [TASKS_PROMPT, PR_NOTE, ISSUE_NOTE].join('\n\n') },
  askTasks: taskAsks.tasksOf,
  afterTurn: async (input) => taskService.card(input),
  connectorResult: async ({ agentId, kind, tool, args, text }) => {
    if (kind === 'github' && /create_pull_request/.test(tool)) return taskService.opened({ agentId, text })
    if (kind === 'github' && /merge_pull_request/.test(tool)) return taskService.merged({ agentId, args })
    if (kind === 'github' && /pull_request/.test(tool)) return taskService.prRead({ agentId, text })
    if (kind === 'linear' && /issue/.test(tool)) return taskService.issued({ agentId, tool, text })
    return undefined
  },
  tools: {
    create_task: defineTool({
      description: 'Call this before you start work someone asked for that takes more than a quick answer: a fix, a change, an investigation, a pull request. Use state doing when you start now. Check list_tasks first so the same work never shows twice. Not for questions you answer right away.',
      input: { title: TITLE, details: DETAILS.optional(), state: z.enum(['todo', 'doing']).optional(), steps: STEPS.optional(), pr: PR.optional(), issue: ISSUE.optional() },
      run: (input, { agent, origin }) => taskService.create({ agentId: agent.id, origin, ...input }),
    }),
    update_task: defineTool({
      description: 'Change one of your tasks: its state, title, details, its steps, a progress note, a pull request you opened for it, or a Linear issue that belongs to it. blocked needs blocked_on. Only a pull request moves a task to review.',
      input: {
        task: ID, state: z.enum(['todo', 'doing', 'blocked', 'done', 'canceled']).optional(), title: TITLE.optional(), details: DETAILS.optional(),
        blocked_on: z.string().max(300).optional().describe('Who or what you wait on, like "Mo to approve the Postgres key".'),
        steps: STEPS.optional(),
        note: z.string().max(4000).optional().describe('A progress note people see in the task, in markdown: one bold plain sentence on what happened and whether anyone must act, then at most 4 one-line bullets (Cause, Impact, Fix, Next). Under about 80 words, no logs or ids.'), pr: PR.optional(), issue: ISSUE.optional(),
      },
      run: (input, { agent, origin }) => taskService.update({ agentId: agent.id, origin, ...input }),
    }),
    list_tasks: defineTool({
      description: 'List the team\'s open tasks, every agent\'s, one line each with whose it is, most recently changed first. Pass agent (a name, yours too) to see one agent\'s, and state to see one state, like done.',
      input: { state: z.enum(TaskState.options).optional(), agent: TargetAgent.optional() },
      run: (input, { agent }) => taskService.listForAgent({ agentId: agent.id, ...input }),
    }),
    get_task: defineTool({
      description: 'Read any task in full, yours or another agent\'s: details, what it waits on, its pull requests and every note, people\'s included.',
      input: { task: ID },
      run: (input, { agent }) => taskService.read({ agentId: agent.id, ...input }),
    }),
  },
})
