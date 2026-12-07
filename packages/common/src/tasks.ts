import * as z from 'zod/mini'

export const TaskState = z.enum(['todo', 'doing', 'blocked', 'review', 'done', 'canceled'])
export type TaskState = z.infer<typeof TaskState>

export const TaskPrState = z.enum(['open', 'merged', 'closed', 'gone'])
export type TaskPrState = z.infer<typeof TaskPrState>

export const TaskChecks = z.nullable(z.enum(['passing', 'failing', 'pending']))
export type TaskChecks = z.infer<typeof TaskChecks>

export const TaskPr = z.object({
  url: z.string(), repo: z.string(), number: z.number(), title: z.nullable(z.string()),
  state: TaskPrState, checks: TaskChecks, mergedAt: z.nullable(z.string()),
})
export type TaskPr = z.infer<typeof TaskPr>

export const TaskIssue = z.object({ url: z.string(), key: z.string(), title: z.nullable(z.string()), state: z.nullable(z.string()) })
export type TaskIssue = z.infer<typeof TaskIssue>

export const TaskStep = z.object({ text: z.string(), done: z.boolean() })
export type TaskStep = z.infer<typeof TaskStep>

export const TaskOrigin = z.object({ threadId: z.nullable(z.string()), label: z.string() })
export type TaskOrigin = z.infer<typeof TaskOrigin>

export const Task = z.object({
  id: z.string(), agentId: z.string(), agentName: z.string(), title: z.string(), details: z.nullable(z.string()),
  state: TaskState, blockedOn: z.nullable(z.string()), origin: TaskOrigin, prs: z.array(TaskPr), issues: z.array(TaskIssue), steps: z.array(TaskStep),
  createdAt: z.string(), updatedAt: z.string(), closedAt: z.nullable(z.string()),
})
export type Task = z.infer<typeof Task>

export const TaskActivity = z.object({
  id: z.string(), kind: z.enum(['note', 'state', 'pr', 'issue']), at: z.string(),
  by: z.object({ kind: z.enum(['agent', 'user', 'github']), id: z.nullable(z.string()), name: z.string() }),
  text: z.nullable(z.string()),
  state: z.nullable(TaskState),
  pr: z.nullable(z.object({ number: z.number(), event: z.enum(['opened', 'merged', 'closed']) })),
})
export type TaskActivity = z.infer<typeof TaskActivity>

export const TaskDetail = z.extend(Task, { activity: z.array(TaskActivity) })
export type TaskDetail = z.infer<typeof TaskDetail>

export const TaskCardItem = z.object({
  id: z.string(), title: z.string(), state: TaskState,
  change: z.enum(['added', 'updated', 'linked']), pr: z.nullable(z.number()),
})
export type TaskCardItem = z.infer<typeof TaskCardItem>

export const UpdateTask = z.object({ state: z.enum(['canceled', 'todo']) })
export type UpdateTask = z.infer<typeof UpdateTask>

export const AddTaskNote = z.object({ text: z.string().check(z.trim(), z.minLength(1), z.maxLength(4000)) })
export type AddTaskNote = z.infer<typeof AddTaskNote>
