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

const ID = z.string().max(40).describe('The task\'s id, like tk_ab12cd34.')
const TITLE = z.string().trim().min(1).max(120).describe('Plain words people understand, like "Fix the Safari login redirect".')
const DETAILS = z.string().max(4000).describe('What done looks like, and anything worth knowing.')
const ISSUE = z.string().max(300).describe('A Linear issue\'s URL, like https://linear.app/acme/issue/AP-123.')
const PR = z.string().max(300).describe('The pull request\'s URL, like https://github.com/acme/app/pull/42.')

export const TASKS_PROMPT = `## Tasks

Your task list shows the team what you're working on, in OpenHut; everyone sees every agent's tasks. When someone asks you to do work that takes more than a quick answer (a fix, a change, an investigation, a pull request, anything with several steps or that runs past this reply), call list_tasks, then create_task with state doing before you start, unless that work already has an open task. Keep it current with update_task: blocked with blocked_on when you wait on a person, done when it's finished, canceled when it's no longer needed. Don't add a task for a question you answer right away. Write titles people understand.

Write each note the way the short-reports skill says: one bold plain sentence on what happened and whether anyone must act, then at most 4 one-line bullets, under about 80 words. Like this:

**Recovered by itself by 01:05. Mo needs to OK a fix.**
- **Cause:** a run is saved a moment late, and a waitpoint call in that gap fails.
- **Impact:** 23 runs failed on 22 platforms.
- **Fix:** PR ready: wait for the run in \`createForPause\`.

Steps inside this turn go in your todo tool. A check at a set time is a routine.`

export const PR_NOTE = 'Every pull request you open belongs to a task: add the task when you start the work, and right after you open the pull request pass its URL as pr to update_task (or to create_task if there\'s no task yet). The task moves to review, and to done when it merges; if every pull request closes without merging, the task closes too. So don\'t set up a routine to watch a pull request.'

export const ISSUE_NOTE = 'A Linear issue you make for a task belongs to it: pass its URL as issue to update_task (OpenHut links it by itself when that task is the one in progress).'

export const tasks = definePlugin({
  name: 'tasks',
  migrate: createTables,
  routes: () => ({ '/api/tasks': taskController }),
  start: () => {
    void taskService.closeFinished().catch((err: unknown) => log.warn({ event: 'tasks.close_finished_failed', error: messageOf(err) }))
    prWatch.start()
    taskAsks.start()
  },
  agent: ({ connections }) => ({ instructions: [TASKS_PROMPT, connections.some(({ kind }) => kind === 'github') && PR_NOTE, connections.some(({ kind }) => kind === 'linear') && ISSUE_NOTE].filter(Boolean).join('\n\n') }),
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
      input: { title: TITLE, details: DETAILS.optional(), state: z.enum(['todo', 'doing']).optional(), pr: PR.optional(), issue: ISSUE.optional() },
      run: (input, { agent, origin }) => taskService.create({ agentId: agent.id, origin, ...input }),
    }),
    update_task: defineTool({
      description: 'Change one of your tasks: its state, title, details, a progress note, a pull request you opened for it, or a Linear issue that belongs to it. blocked needs blocked_on. Only a pull request moves a task to review.',
      input: {
        task: ID, state: z.enum(['todo', 'doing', 'blocked', 'done', 'canceled']).optional(), title: TITLE.optional(), details: DETAILS.optional(),
        blocked_on: z.string().max(300).optional().describe('Who or what you wait on, like "Mo to approve the Postgres key".'),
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
