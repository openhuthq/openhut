import * as z from 'zod'
import { TaskState } from '@openhut/common/tasks.ts'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { createTables } from './tables.ts'
import { taskController } from './routes.ts'
import { prWatch } from './prs.ts'
import { taskService } from './service.ts'

const ID = z.string().max(40).describe('The task\'s id, like tk_ab12cd34.')
const TITLE = z.string().trim().min(1).max(120).describe('Plain words people understand, like "Fix the Safari login redirect".')
const DETAILS = z.string().max(4000).describe('What done looks like, and anything worth knowing.')
const PR = z.string().max(300).describe('The pull request\'s URL, like https://github.com/acme/app/pull/42.')

export const TASKS_PROMPT = `## Tasks

Keep a task for each piece of work that outlasts this turn: something you were asked to do, a fix, a follow-up. Check list_tasks before you add one, so the same work never shows twice, and to pick up where you left off. Move it with update_task as you go: doing when you start, blocked with blocked_on when you wait on a person, done when it's finished, canceled when it's no longer needed. The people who can use you see this list in OpenHut, so write titles they understand.

Steps inside this turn go in your todo tool. A follow-up at a set time is a routine. A task is work a person would want to see.`

export const PR_NOTE = 'Every pull request you open belongs to a task. Pass its URL as pr to update_task, or to create_task if there\'s no task for it yet. The task moves to review, and to done when it merges.'

export const tasks = definePlugin({
  name: 'tasks',
  migrate: createTables,
  routes: () => ({ '/api/tasks': taskController }),
  start: () => prWatch.start(),
  agent: ({ connections }) => ({ instructions: connections.some(({ kind }) => kind === 'github') ? `${TASKS_PROMPT}\n\n${PR_NOTE}` : TASKS_PROMPT }),
  afterTurn: async (input) => taskService.card(input),
  tools: {
    create_task: defineTool({
      description: 'Add a task to your list for work that outlasts this turn, or for a pull request you opened that has no task yet. Check list_tasks first.',
      input: { title: TITLE, details: DETAILS.optional(), state: z.enum(['todo', 'doing']).optional(), pr: PR.optional() },
      run: (input, { agent, origin }) => taskService.create({ agentId: agent.id, origin, ...input }),
    }),
    update_task: defineTool({
      description: 'Change one of your tasks: its state, title, details, a progress note, or a pull request you opened for it. blocked needs blocked_on. Only a pull request moves a task to review.',
      input: {
        task: ID, state: z.enum(['todo', 'doing', 'blocked', 'done', 'canceled']).optional(), title: TITLE.optional(), details: DETAILS.optional(),
        blocked_on: z.string().max(300).optional().describe('Who or what you wait on, like "Mo to approve the Postgres key".'),
        note: z.string().max(4000).optional().describe('A short progress note people see in the task.'), pr: PR.optional(),
      },
      run: (input, { agent, origin }) => taskService.update({ agentId: agent.id, origin, ...input }),
    }),
    list_tasks: defineTool({
      description: 'List your open tasks, one line each, most recently changed first. Pass state to see one state, like done.',
      input: { state: z.enum(TaskState.options).optional() },
      run: (input, { agent }) => taskService.listForAgent({ agentId: agent.id, ...input }),
    }),
    get_task: defineTool({
      description: 'Read one of your tasks in full: details, what it waits on, its pull requests and every note, people\'s included.',
      input: { task: ID },
      run: (input, { agent }) => taskService.read({ agentId: agent.id, ...input }),
    }),
  },
  wakes: {
    due: ({ agentId }) => taskService.due({ agentId }),
    picked: ({ agentId, id }) => taskService.picked({ agentId, id }),
  },
})
