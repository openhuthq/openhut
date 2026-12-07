import type { Selectable } from 'kysely'
import type { Task, TaskActivity, TaskCardItem, TaskChecks, TaskDetail, TaskPrState, TaskState } from '@openhut/common/tasks.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import { inbox } from '../../server/inbox/inbox.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { Origin } from '../../server/inbox/routines.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { newId } from '../../server/platform/secrets.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import type { Caller } from '../../server/team/identity.ts'
import { roster } from '../../server/team/people.ts'

export const KEPT_DAYS = 90
export const MAX_NOTES = 200
const MAX_LISTED = 50
const MAX_OPEN = 200
const MAX_PRS = 20
const DAY_MS = 86_400_000
const CARD_MS = 60 * 60_000
const ISSUE_URL = /^https:\/\/linear\.app\/([\w-]+)\/issue\/([a-z][a-z0-9]*-\d+)(?:[/?#].*)?$/i
const ISSUE_IN = /https:\/\/linear\.app\/[\w-]+\/issue\/[a-z][a-z0-9]*-\d+/i
const PR_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?(?:[?#].*)?$/i
const CLOSED: TaskState[] = ['done', 'canceled']
const shown = new Map<string, Map<string, { at: number; item: TaskCardItem }>>()

export const STATE_NAMES: Record<TaskState, string> = { todo: 'To do', doing: 'In progress', blocked: 'Needs you', review: 'In review', done: 'Done', canceled: 'Canceled' }

export type TaskRow = Selectable<Database['task']>
type PrRow = Selectable<Database['task_pr']>
type IssueRow = Selectable<Database['task_issue']>
type ActivityRow = Selectable<Database['task_activity']>
export type By = { kind: 'agent' | 'user' | 'github'; id: string | null; name: string }
type Step = { text: string; done: boolean }
type Change = { state?: TaskState; title?: string; details?: string; blocked_on?: string; note?: string; pr?: string; issue?: string; steps?: Step[] }
export type PrCheck = { state: TaskPrState; title?: string | null; checks?: TaskChecks; head?: string | null; etag?: string | null; mergedAt?: string | null }

export function parsePr(url: string): { url: string; repo: string; number: number } {
  const match = PR_URL.exec(url.trim())
  if (!match) throw new HttpError(400, `${url} isn't a pull request link. Send one like https://github.com/acme/app/pull/42.`, { param: 'pr' })
  const repo = match[1]!.toLowerCase()
  const number = Number(match[2])
  return { url: `https://github.com/${repo}/pull/${number}`, repo, number }
}

export function parseIssue(url: string): { url: string; key: string } {
  const match = ISSUE_URL.exec(url.trim())
  if (!match) throw new HttpError(400, `${url} isn't a Linear issue link. Send one like https://linear.app/acme/issue/AP-123.`, { param: 'issue' })
  const key = match[2]!.toUpperCase()
  return { url: `https://linear.app/${match[1]!.toLowerCase()}/issue/${key}`, key }
}

export function issueIn(text: string): { url: string; key: string; title?: string; state?: string } | undefined {
  const found = ISSUE_IN.exec(text)?.[0]
  if (!found) return undefined
  const body = (() => { try { return JSON.parse(text) as unknown } catch { return undefined } })()
  const fields = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}
  const named = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value.trim().slice(0, 300) || undefined
    return value && typeof value === 'object' && 'name' in value ? named((value as { name: unknown }).name) : undefined
  }
  const title = named(fields.title)
  const state = named(fields.status) ?? named(fields.state)
  return { ...parseIssue(found), ...title && { title }, ...state && { state } }
}

export function settle(prs: Pick<PrRow, 'number' | 'state'>[]): { state: TaskState; blockedOn: string | null; note?: string } | undefined {
  if (!prs.length) return undefined
  if (prs.some((pr) => pr.state === 'open')) return { state: 'review', blockedOn: null }
  const numbers = (state: string) => prs.filter((pr) => pr.state === state).map((pr) => `#${pr.number}`).join(', ')
  if (prs.every((pr) => pr.state === 'merged' || pr.state === 'closed')) {
    return prs.some((pr) => pr.state === 'merged')
      ? { state: 'done', blockedOn: null, note: `Done because ${numbers('merged')} merged` }
      : { state: 'canceled', blockedOn: null, note: `Closed because ${numbers('closed')} closed` }
  }
  if (prs.some((pr) => pr.state === 'merged')) return { state: 'done', blockedOn: null, note: `Done because ${numbers('merged')} merged` }
  const last = [...prs].sort((a, b) => b.number - a.number)[0]!
  return { state: 'blocked', blockedOn: `#${last.number} can't be found on GitHub anymore` }
}

export function similar(a: string, b: string): boolean {
  const words = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2))
  const [x, y] = [words(a), words(b)]
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase()
  const shared = [...x].filter((word) => y.has(word)).length
  return shared / new Set([...x, ...y]).size >= 0.5
}

const iso = (value: Date | string | null): string | null => value === null ? null : new Date(value).toISOString()
const missing = (): HttpError => new HttpError(404, 'That task doesn’t exist, or you can’t open it.')
const notYours = (id: string): HttpError => new HttpError(404, `You have no task ${id}. Check list_tasks.`, { param: 'task' })
const quoted = (text: string): string => JSON.stringify(text)
let lastActivity = 0
const activityId = (): string => {
  lastActivity = Math.max(lastActivity + 1, Date.now() * 1000)
  return `ta_${lastActivity.toString(36)}`
}

export async function agentBy(agentId: string): Promise<By> {
  const row = await db.selectFrom('agent').select('name').where('id', '=', agentId).executeTakeFirst()
  return { kind: 'agent', id: agentId, name: row?.name ?? 'The agent' }
}

export async function userBy(actor: Caller): Promise<By> {
  const row = await db.selectFrom(roster()).select(['name', 'email']).where('id', '=', actor.id).executeTakeFirst()
  return { kind: 'user', id: actor.id, name: row?.name || row?.email.split('@')[0] || actor.email || 'Someone' }
}

export const changed = ({ agentId, id }: { agentId: string; id: string }): void => emit({ name: 'task.changed', target: { type: 'task', id, agentId } })

const GITHUB: By = { kind: 'github', id: null, name: 'GitHub' }

export async function addActivity({ taskId, by, told = true, ...fields }: { taskId: string; by: By; told?: boolean; kind: ActivityRow['kind']; text?: string | null; state?: TaskState | null; prNumber?: number | null; prEvent?: ActivityRow['pr_event'] }): Promise<void> {
  const row = await db.insertInto('task_activity').values({
    id: activityId(), task_id: taskId, kind: fields.kind, by_kind: by.kind, by_id: by.id, by_name: by.name,
    text: fields.text ?? null, state: fields.state ?? null, pr_number: fields.prNumber ?? null, pr_event: fields.prEvent ?? null, told,
  }).returningAll().executeTakeFirstOrThrow()
  if (!told) await tellAgent(row)
}

async function tellAgent(row: ActivityRow): Promise<void> {
  const task = await db.selectFrom('task').selectAll().where('id', '=', row.task_id).executeTakeFirstOrThrow()
  const origin = task.origin ? Origin.parse(JSON.parse(task.origin)) : { platform: APP_PLATFORM, chat_id: task.agent_id }
  const said = [{ ref: row.id, at: new Date(row.created_at), author: 'OpenHut', text: wakeText({ task, rows: [row] }), meta: { wake: true, task: task.id, origin } }]
  await inbox.receive({ agentId: task.agent_id, where: task.thread_id ?? await inbox.whereOf({ agentId: task.agent_id, origin }), said })
    .catch((err: unknown) => log.warn({ event: 'task.tell_failed', task: task.id, error: messageOf(err) }))
}

export async function move({ row, state, blockedOn = null, by, told = true, note = null }: { row: TaskRow; state: TaskState; blockedOn?: string | null; by: By; told?: boolean; note?: string | null }): Promise<TaskRow> {
  const reason = state === 'blocked' ? blockedOn : null
  if (row.state === state && row.blocked_on === reason) return row
  const closed = CLOSED.includes(state)
  const next = await db.updateTable('task').set({ state, blocked_on: reason, closed_at: closed ? row.closed_at ?? new Date() : null, updated_at: new Date() })
    .where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
  if (row.state !== state || reason) await addActivity({ taskId: row.id, by, told, kind: 'state', state, text: reason ?? note })
  return next
}

export async function prsOf(ids: string[]): Promise<Map<string, PrRow[]>> {
  const rows = ids.length ? await db.selectFrom('task_pr').selectAll().where('task_id', 'in', ids).orderBy('created_at').execute() : []
  const byTask = new Map<string, PrRow[]>()
  for (const row of rows) byTask.set(row.task_id, [...byTask.get(row.task_id) ?? [], row])
  return byTask
}

async function issuesOf(ids: string[]): Promise<Map<string, IssueRow[]>> {
  const rows = ids.length ? await db.selectFrom('task_issue').selectAll().where('task_id', 'in', ids).orderBy('created_at').execute() : []
  const byTask = new Map<string, IssueRow[]>()
  for (const row of rows) byTask.set(row.task_id, [...byTask.get(row.task_id) ?? [], row])
  return byTask
}

function taskOf({ row, prs, issues, names }: { row: TaskRow; prs: PrRow[]; issues: IssueRow[]; names: Map<string, string> }): Task {
  return {
    id: row.id, agentId: row.agent_id, agentName: names.get(row.agent_id) ?? '', title: row.title, details: row.details, state: row.state, blockedOn: row.blocked_on,
    origin: { threadId: row.thread_id, label: row.origin_label },
    prs: prs.map((pr) => ({ url: pr.url, repo: pr.repo, number: pr.number, title: pr.title, state: pr.state, checks: pr.checks, mergedAt: iso(pr.merged_at) })),
    issues: issues.map((issue) => ({ url: issue.url, key: issue.key, title: issue.title, state: issue.state })), steps: row.steps,
    createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!, closedAt: iso(row.closed_at),
  }
}

function activityOf(row: ActivityRow): TaskActivity {
  return {
    id: row.id, kind: row.kind, at: iso(row.created_at)!, by: { kind: row.by_kind, id: row.by_id, name: row.by_name },
    text: row.text, state: row.state, pr: row.pr_number !== null && row.pr_event ? { number: row.pr_number, event: row.pr_event } : null,
  }
}

async function ownTask({ agentId, id }: { agentId: string; id: string }): Promise<TaskRow> {
  const row = await db.selectFrom('task').selectAll().where('id', '=', id).where('agent_id', '=', agentId).executeTakeFirst()
  if (!row) throw notYours(id)
  return row
}

async function found(id: string): Promise<TaskRow> {
  const row = await db.selectFrom('task').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw missing()
  return row
}

async function viewable({ actor, id }: { actor: Caller; id: string }): Promise<TaskRow> {
  const row = await found(id)
  await agentService.requireUse({ actor, id: row.agent_id }).catch(() => { throw new HttpError(403, 'Only people who can use this agent can change its tasks.') })
  return row
}

async function namesOf(): Promise<Map<string, string>> {
  return new Map((await db.selectFrom('agent').select(['id', 'name']).execute()).map((row) => [row.id, row.name]))
}

async function placeOf({ agentId, origin }: { agentId: string; origin: unknown }): Promise<{ origin: string | null; threadId: string | null; label: string }> {
  const parsed = Origin.safeParse(origin).data
  if (!parsed) return { origin: null, threadId: agentId, label: 'this chat' }
  const threadId = await threadService.threadOfOrigin({ agentId, origin: parsed }) ?? null
  const label = parsed.platform === APP_PLATFORM ? 'this chat' : parsed.chat_name ? `#${parsed.chat_name.replace(/^#/, '')}` : parsed.platform.charAt(0).toUpperCase() + parsed.platform.slice(1)
  return { origin: JSON.stringify(parsed), threadId, label }
}

function remember({ agentId, threadId, item }: { agentId: string; threadId: string | null; item: TaskCardItem }): void {
  if (!threadId) return
  const key = `${agentId}:${threadId}`
  const held = shown.get(key) ?? new Map()
  const before = held.get(item.id)?.item
  held.set(item.id, { at: Date.now(), item: { ...item, change: before?.change === 'added' ? 'added' : item.change, pr: item.pr ?? before?.pr ?? null } })
  shown.set(key, held)
}

async function threadOfCall({ agentId, origin }: { agentId: string; origin: unknown }): Promise<string | null> {
  const parsed = Origin.safeParse(origin).data
  return parsed ? await threadService.threadOfOrigin({ agentId, origin: parsed }) ?? null : null
}

async function link({ row, url, by }: { row: TaskRow; url: string; by: By }): Promise<{ row: TaskRow; number: number }> {
  const pr = parsePr(url)
  const count = await db.selectFrom('task_pr').select((eb) => eb.fn.countAll<number>().as('n')).where('task_id', '=', row.id).executeTakeFirstOrThrow()
  const added = Number(count.n) < MAX_PRS
    ? await db.insertInto('task_pr').values({ task_id: row.id, ...pr }).onConflict((conflict) => conflict.columns(['task_id', 'url']).doNothing()).returning('url').executeTakeFirst()
    : undefined
  const known = added ?? await db.selectFrom('task_pr').select('url').where('task_id', '=', row.id).where('url', '=', pr.url).executeTakeFirst()
  if (!known) throw new HttpError(400, `A task holds at most ${MAX_PRS} pull requests. Add a new task for this one.`, { param: 'pr' })
  if (added) await addActivity({ taskId: row.id, by, kind: 'pr', prNumber: pr.number, prEvent: 'opened' })
  const outcome = settle((await prsOf([row.id])).get(row.id) ?? [])
  return { row: outcome ? await move({ row, state: outcome.state, blockedOn: outcome.blockedOn, by }) : row, number: pr.number }
}

async function linkIssue({ row, url, by, title, state }: { row: TaskRow; url: string; by: By; title?: string; state?: string }): Promise<string> {
  const issue = parseIssue(url)
  const count = await db.selectFrom('task_issue').select((eb) => eb.fn.countAll<number>().as('n')).where('task_id', '=', row.id).executeTakeFirstOrThrow()
  const fields = { ...title && { title }, ...state && { state } }
  const added = Number(count.n) < MAX_PRS
    ? await db.insertInto('task_issue').values({ task_id: row.id, ...issue, ...fields }).onConflict((conflict) => conflict.columns(['task_id', 'url']).doNothing()).returning('url').executeTakeFirst()
    : undefined
  if (!added) {
    const known = await db.updateTable('task_issue').set(fields.title || fields.state ? fields : { key: issue.key }).where('task_id', '=', row.id).where('url', '=', issue.url).returning('url').executeTakeFirst()
    if (!known) throw new HttpError(400, `A task holds at most ${MAX_PRS} issues. Add a new task for this one.`, { param: 'issue' })
    return issue.key
  }
  await addActivity({ taskId: row.id, by, kind: 'issue', text: issue.key })
  await db.updateTable('task').set({ updated_at: new Date() }).where('id', '=', row.id).execute()
  return issue.key
}

function prLine(prs: PrRow[]): string {
  return prs.map((pr) => `#${pr.number} ${pr.state}${pr.checks ? `, checks ${pr.checks}` : ''}`).join(', ')
}

function wakeText({ task, rows }: { task: Pick<TaskRow, 'id' | 'title'>; rows: ActivityRow[] }): string {
  const notes = new Map<string, string[]>()
  const said: string[] = []
  for (const row of rows) {
    if (row.kind === 'note' && row.text) notes.set(row.by_name, [...notes.get(row.by_name) ?? [], quoted(row.text)])
    else if (row.kind === 'state' && row.by_kind === 'github' && row.text) said.push(`${row.text}, so it needs you now.`)
    else if (row.kind === 'state' && row.state === 'canceled') said.push(`${row.by_name} canceled it.`)
    else if (row.kind === 'state' && row.state === 'todo') said.push(`${row.by_name} reopened it.`)
  }
  const added = [...notes].map(([name, texts]) => `${name} added ${texts.length === 1 ? 'a note' : `${texts.length} notes`}: ${texts.join(' ')}`)
  return `On your task "${task.title}" (${task.id}): ${[...added, ...said].join(' ')} Answer here and update the task.`
}

export const taskService = {
  async create({ agentId, origin, title, details, state = 'todo', pr, issue, steps = [] }: { agentId: string; origin: unknown; title: string; details?: string; state?: 'todo' | 'doing'; pr?: string; issue?: string; steps?: Step[] }): Promise<string> {
    if (pr) parsePr(pr)
    if (issue) parseIssue(issue)
    const open = await db.selectFrom('task').select(['id', 'title', 'state']).where('agent_id', '=', agentId).where('state', 'not in', CLOSED).execute()
    if (open.length >= MAX_OPEN) throw new HttpError(409, `You have ${MAX_OPEN} open tasks. Finish or cancel some with update_task first.`)
    const place = await placeOf({ agentId, origin })
    const by = await agentBy(agentId)
    let row = await db.insertInto('task').values({
      id: newId('tk'), agent_id: agentId, title: title.trim(), details: details?.trim() || null, state, steps: JSON.stringify(steps),
      origin: place.origin, thread_id: place.threadId, origin_label: place.label,
    }).returningAll().executeTakeFirstOrThrow()
    await addActivity({ taskId: row.id, by, kind: 'state', state })
    const linked = pr ? await link({ row, url: pr, by }) : undefined
    row = linked?.row ?? row
    const key = issue ? await linkIssue({ row, url: issue, by }) : undefined
    remember({ agentId, threadId: await threadOfCall({ agentId, origin }), item: { id: row.id, title: row.title, state: row.state, change: 'added', pr: linked?.number ?? null } })
    changed({ agentId, id: row.id })
    const twins = open.filter((each) => similar(each.title, row.title))
    const twin = twins.length ? ` You already have ${twins.slice(0, 3).map((each) => `${each.id} "${each.title}" (${STATE_NAMES[each.state]})`).join(', ')} open; if it's the same work, cancel this one and keep that.` : ''
    return `Added ${row.id} "${row.title}" (${STATE_NAMES[row.state]}).${linked ? ` Linked #${linked.number}.` : ''}${key ? ` Linked ${key}.` : ''}${twin}`
  },

  async update({ agentId, origin, task, state, title, details, blocked_on, note, pr, issue, steps }: { agentId: string; origin: unknown; task: string } & Change): Promise<string> {
    let row = await ownTask({ agentId, id: task })
    if (state === 'review') throw new HttpError(400, 'Only a pull request moves a task to review. Pass its URL as pr.', { param: 'state' })
    if (state === 'blocked' && !blocked_on?.trim()) throw new HttpError(400, 'Say what you wait on in blocked_on, like "Mo to pick a launch date".', { param: 'blocked_on' })
    if (pr) parsePr(pr)
    if (issue) parseIssue(issue)
    const by = await agentBy(agentId)
    if (title?.trim() || details !== undefined || steps) {
      row = await db.updateTable('task').set({ ...title?.trim() && { title: title.trim() }, ...details !== undefined && { details: details.trim() || null }, ...steps && { steps: JSON.stringify(steps) }, updated_at: new Date() })
        .where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
    }
    if (note?.trim()) {
      await addActivity({ taskId: row.id, by, kind: 'note', text: note.trim() })
      row = await db.updateTable('task').set({ updated_at: new Date() }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
    }
    if (state) row = await move({ row, state, blockedOn: blocked_on?.trim() ?? null, by })
    const linked = pr ? await link({ row, url: pr, by }) : undefined
    row = linked?.row ?? row
    const key = issue ? await linkIssue({ row, url: issue, by }) : undefined
    remember({ agentId, threadId: await threadOfCall({ agentId, origin }), item: { id: row.id, title: row.title, state: row.state, change: linked ? 'linked' : 'updated', pr: linked?.number ?? null } })
    changed({ agentId, id: row.id })
    const where = row.state === 'blocked' ? `needs you: ${row.blocked_on}` : `is ${STATE_NAMES[row.state]}`
    return `${linked ? `Linked #${linked.number}. ` : ''}${key ? `Linked ${key}. ` : ''}${row.id} "${row.title}" ${where}.`
  },

  async opened({ agentId, text }: { agentId: string; text: string }): Promise<string | undefined> {
    const found = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/i.exec(text)?.[0]
    if (!found) return undefined
    const pr = parsePr(found)
    const known = await db.selectFrom('task_pr').innerJoin('task', 'task.id', 'task_pr.task_id').select('task.id').where('task.agent_id', '=', agentId).where('task_pr.url', '=', pr.url).executeTakeFirst()
    if (known) return undefined
    const doing = await db.selectFrom('task').selectAll().where('agent_id', '=', agentId).where('state', '=', 'doing').execute()
    if (doing.length !== 1) return `OpenHut: #${pr.number} isn't on a task yet. Pass ${pr.url} as pr to update_task on the task it belongs to, or to create_task if there's none.`
    const linked = await link({ row: doing[0]!, url: pr.url, by: await agentBy(agentId) })
    changed({ agentId, id: linked.row.id })
    return `OpenHut linked #${pr.number} to your task ${linked.row.id} "${linked.row.title}", now ${STATE_NAMES[linked.row.state]}.`
  },

  async merged({ agentId, args }: { agentId: string; args: Record<string, unknown> }): Promise<string | undefined> {
    const number = Number(args.pullNumber ?? args.pull_number)
    if (typeof args.owner !== 'string' || typeof args.repo !== 'string' || !Number.isInteger(number)) return undefined
    return seen({ agentId, url: `https://github.com/${args.owner}/${args.repo}/pull/${number}`, next: { state: 'merged', mergedAt: new Date().toISOString() } })
  },

  async prRead({ agentId, text }: { agentId: string; text: string }): Promise<string | undefined> {
    const body = (() => { try { return JSON.parse(text) as unknown } catch { return undefined } })()
    const pull = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}
    if (typeof pull.html_url !== 'string' || !PR_URL.test(pull.html_url)) return undefined
    const mergedAt = typeof pull.merged_at === 'string' ? pull.merged_at : null
    const state = pull.merged === true || mergedAt ? 'merged' : pull.state === 'closed' ? 'closed' : pull.state === 'open' ? 'open' : undefined
    if (!state) return undefined
    return seen({ agentId, url: pull.html_url, next: { state, ...typeof pull.title === 'string' && { title: pull.title.slice(0, 300) }, ...mergedAt && { mergedAt } } })
  },

  async issued({ agentId, tool, text }: { agentId: string; tool: string; text: string }): Promise<string | undefined> {
    const found = issueIn(text)
    if (!found) return undefined
    const known = await db.selectFrom('task_issue').innerJoin('task', 'task.id', 'task_issue.task_id').select(['task.id', 'task_issue.title', 'task_issue.state'])
      .where('task.agent_id', '=', agentId).where('task_issue.url', '=', found.url).execute()
    if (known.length) {
      const fresh = { ...found.title && { title: found.title }, ...found.state && { state: found.state } }
      const stale = known.filter((each) => (fresh.title && fresh.title !== each.title) || (fresh.state && fresh.state !== each.state))
      if (stale.length) await db.updateTable('task_issue').set(fresh).where('url', '=', found.url).where('task_id', 'in', stale.map((each) => each.id)).execute()
      for (const each of stale) changed({ agentId, id: each.id })
      return undefined
    }
    if (!/^(create|update|save)_issue$/.test(tool)) return undefined
    const doing = await db.selectFrom('task').selectAll().where('agent_id', '=', agentId).where('state', '=', 'doing').execute()
    if (doing.length !== 1) return `OpenHut: ${found.key} isn't on a task yet. If it belongs to one, pass ${found.url} as issue to update_task.`
    await linkIssue({ row: doing[0]!, url: found.url, by: await agentBy(agentId), title: found.title, state: found.state })
    changed({ agentId, id: doing[0]!.id })
    return `OpenHut linked ${found.key} to your task ${doing[0]!.id} "${doing[0]!.title}".`
  },

  async listForAgent({ agentId, state, agent }: { agentId: string; state?: TaskState; agent?: string }): Promise<string> {
    const only = agent === undefined ? undefined : await agentService.named({ from: agentId, name: agent })
    let query = db.selectFrom('task').selectAll()
    if (only) query = query.where('agent_id', '=', only.id)
    query = state ? query.where('state', '=', state) : query.where('state', 'not in', CLOSED)
    const rows = await query.orderBy('updated_at', 'desc').limit(MAX_LISTED + 1).execute()
    const whose = only ? `${only.id === agentId ? 'You have' : `${only.name} has`}` : 'Nobody has'
    if (!rows.length) return state ? `${whose} no tasks in ${STATE_NAMES[state]}.` : `${whose} no open tasks.`
    const names = await namesOf()
    const prs = await prsOf(rows.map((row) => row.id))
    const issues = await issuesOf(rows.map((row) => row.id))
    const lines = rows.slice(0, MAX_LISTED).map((row) => {
      const linked = prs.get(row.id) ?? []
      const tickets = (issues.get(row.id) ?? []).map((each) => each.key).join(', ')
      return [row.id, row.agent_id === agentId ? 'yours' : names.get(row.agent_id), STATE_NAMES[row.state], row.title, row.blocked_on && `waits on ${row.blocked_on}`, linked.length && prLine(linked), tickets].filter(Boolean).join(' · ')
    })
    return rows.length > MAX_LISTED ? [...lines, `Only the ${MAX_LISTED} most recently changed are shown.`].join('\n') : lines.join('\n')
  },

  async read({ agentId, task }: { agentId: string; task: string }): Promise<string> {
    const row = await found(task).catch(() => { throw notYours(task) })
    const prs = (await prsOf([row.id])).get(row.id) ?? []
    const issues = (await issuesOf([row.id])).get(row.id) ?? []
    const activity = await db.selectFrom('task_activity').selectAll().where('task_id', '=', row.id).orderBy('created_at').orderBy('id').execute()
    const lines = activity.map((each) => {
      const when = iso(each.created_at)!.slice(0, 16).replace('T', ' ')
      if (each.kind === 'note') return `${when} ${each.by_name}: ${quoted(each.text ?? '')}`
      if (each.kind === 'pr') return `${when} #${each.pr_number} ${each.pr_event}`
      if (each.kind === 'issue') return `${when} linked ${each.text}`
      return `${when} ${each.by_name} moved it to ${STATE_NAMES[each.state ?? 'todo']}${each.text ? ` (${each.text})` : ''}`
    })
    return [
      `${row.id} "${row.title}" · ${STATE_NAMES[row.state]} · ${row.agent_id === agentId ? 'yours' : (await namesOf()).get(row.agent_id)}`,
      row.details && `Details: ${row.details}`,
      row.blocked_on && `Waits on: ${row.blocked_on}`,
      prs.length ? `Pull requests: ${prs.map((pr) => `${pr.url} (${pr.state}${pr.checks ? `, checks ${pr.checks}` : ''})`).join(', ')}` : '',
      issues.length ? `Issues: ${issues.map((issue) => `${issue.url}${issue.state ? ` (${issue.state})` : ''}`).join(', ')}` : '',
      'Activity:', ...lines,
    ].filter(Boolean).join('\n')
  },

  async list({ actor, agentId, states }: { actor: Caller; agentId?: string; states?: TaskState[] }): Promise<Task[]> {
    let query = db.selectFrom('task').selectAll()
    if (agentId) query = query.where('agent_id', '=', agentId)
    if (states?.length) query = query.where('state', 'in', states)
    const rows = await query
      .where((eb) => eb.or([eb('closed_at', 'is', null), eb('closed_at', '>', new Date(Date.now() - KEPT_DAYS * DAY_MS))]))
      .orderBy('updated_at', 'desc').execute()
    const prs = await prsOf(rows.map((row) => row.id))
    const issues = await issuesOf(rows.map((row) => row.id))
    const names = await namesOf()
    return rows.map((row) => taskOf({ row, prs: prs.get(row.id) ?? [], issues: issues.get(row.id) ?? [], names }))
  },

  async detail({ actor, id }: { actor: Caller; id: string }): Promise<TaskDetail> {
    return detailOf(await found(id))
  },

  async setState({ actor, id, state }: { actor: Caller; id: string; state: 'canceled' | 'todo' }): Promise<TaskDetail> {
    const row = await viewable({ actor, id })
    if (state === 'todo' && !CLOSED.includes(row.state)) throw new HttpError(409, 'This task is still open. Only a done or canceled task can be reopened.', { param: 'state' })
    if (state === 'canceled' && row.state === 'canceled') return detailOf(row)
    const by = await userBy(actor)
    const reopened = await move({ row, state, by, told: false })
    const open = state === 'todo' && settle((await prsOf([id])).get(id) ?? [])?.state === 'review'
    const next = open ? await move({ row: reopened, state: 'review', by }) : reopened
    changed({ agentId: row.agent_id, id })
    return detailOf(next)
  },

  async addNote({ actor, id, text }: { actor: Caller; id: string; text: string }): Promise<TaskDetail> {
    const row = await viewable({ actor, id })
    const count = await db.selectFrom('task_activity').select((eb) => eb.fn.countAll<number>().as('n')).where('task_id', '=', id).where('kind', '=', 'note').executeTakeFirstOrThrow()
    if (Number(count.n) >= MAX_NOTES) throw new HttpError(409, `A task holds at most ${MAX_NOTES} notes. Ask the agent in the chat instead.`, { param: 'text' })
    await addActivity({ taskId: id, by: await userBy(actor), kind: 'note', text: text.trim(), told: false })
    changed({ agentId: row.agent_id, id })
    return detailOf(await db.updateTable('task').set({ updated_at: new Date() }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow())
  },

  card({ agentId, threadId, since }: { agentId: string; threadId: string; since: Date }): { type: 'data-tasks'; data: TaskCardItem[] } | undefined {
    const key = `${agentId}:${threadId}`
    const held = shown.get(key)
    shown.delete(key)
    const items = [...held?.values() ?? []].filter((each) => each.at >= since.getTime() && Date.now() - each.at < CARD_MS).map((each) => each.item)
    return items.length ? { type: 'data-tasks', data: items } : undefined
  },

  async title({ agentId, id }: { agentId: string; id: string }): Promise<string | undefined> {
    return (await db.selectFrom('task').select('title').where('id', '=', id).where('agent_id', '=', agentId).executeTakeFirst())?.title
  },

  async watched({ now = Date.now() }: { now?: number } = {}): Promise<(PrRow & { agent_id: string })[]> {
    return db.selectFrom('task_pr').innerJoin('task', 'task.id', 'task_pr.task_id').selectAll('task_pr').select('task.agent_id')
      .where('task_pr.state', '=', 'open').where('task_pr.fails', '<', PR_FAILS).where('task.state', 'not in', CLOSED)
      .where((eb) => eb.or([
        eb('task_pr.checked_at', 'is', null),
        eb.and([eb('task_pr.created_at', '>', new Date(now - DAY_MS)), eb('task_pr.checked_at', '<=', new Date(now - FRESH_POLL_MS))]),
        eb('task_pr.checked_at', '<=', new Date(now - OLD_POLL_MS)),
      ]))
      .orderBy('task_pr.checked_at', (ob) => ob.asc().nullsFirst()).execute()
  },

  async failed({ taskId, url, terminal }: { taskId: string; url: string; terminal: boolean }): Promise<number> {
    const row = await db.updateTable('task_pr').set((eb) => ({ fails: terminal ? PR_FAILS : eb('fails', '+', 1), checked_at: new Date() }))
      .where('task_id', '=', taskId).where('url', '=', url).returning('fails').executeTakeFirst()
    return row?.fails ?? 0
  },

  async checked({ taskId, url, next }: { taskId: string; url: string; next: PrCheck }): Promise<{ from: TaskState; to: TaskState } | undefined> {
    const before = await db.selectFrom('task_pr').selectAll().where('task_id', '=', taskId).where('url', '=', url).executeTakeFirst()
    if (!before) return undefined
    await db.updateTable('task_pr').set({
      state: next.state, fails: 0, checked_at: new Date(),
      ...next.title !== undefined && { title: next.title }, ...next.checks !== undefined && { checks: next.checks },
      ...next.head !== undefined && { head: next.head }, ...next.etag !== undefined && { etag: next.etag }, ...next.mergedAt !== undefined && { merged_at: next.mergedAt },
    }).where('task_id', '=', taskId).where('url', '=', url).execute()
    const row = await db.selectFrom('task').selectAll().where('id', '=', taskId).executeTakeFirstOrThrow()
    if (before.state !== next.state || (next.checks !== undefined && next.checks !== before.checks) || (next.title !== undefined && next.title !== before.title)) changed({ agentId: row.agent_id, id: taskId })
    if (before.state === next.state) return undefined
    if (next.state === 'merged' || next.state === 'closed') await addActivity({ taskId, by: GITHUB, kind: 'pr', prNumber: before.number, prEvent: next.state })
    if (CLOSED.includes(row.state)) return undefined
    const outcome = settle((await prsOf([taskId])).get(taskId) ?? [])
    if (!outcome || outcome.state === row.state || (row.state !== 'review' && !CLOSED.includes(outcome.state))) return undefined
    await move({ row, state: outcome.state, blockedOn: outcome.blockedOn, by: GITHUB, told: outcome.state !== 'blocked', note: outcome.note })
    log.info({ event: 'tasks.pr_moved', agent: row.agent_id, task: taskId, repo: before.repo, from: row.state, to: outcome.state })
    return { from: row.state, to: outcome.state }
  },

  async closeFinished(): Promise<number> {
    const rows = await db.selectFrom('task').selectAll().where('state', 'not in', CLOSED).where((eb) => eb.exists(eb.selectFrom('task_pr').select('task_pr.task_id').whereRef('task_pr.task_id', '=', 'task.id')))
      .where((eb) => eb.not(eb.exists(eb.selectFrom('task_activity').select('task_activity.id').whereRef('task_activity.task_id', '=', 'task.id').where('task_activity.by_kind', '=', 'github').where('task_activity.kind', '=', 'state').where('task_activity.state', 'in', CLOSED)))).execute()
    const prs = await prsOf(rows.map((row) => row.id))
    let closed = 0
    for (const row of rows) {
      const outcome = settle(prs.get(row.id) ?? [])
      if (!outcome || !CLOSED.includes(outcome.state) || !(prs.get(row.id) ?? []).every((pr) => pr.state === 'merged' || pr.state === 'closed')) continue
      await move({ row, state: outcome.state, by: GITHUB, note: outcome.note })
      changed({ agentId: row.agent_id, id: row.id })
      closed++
    }
    if (closed) log.info({ event: 'tasks.closed_finished', closed })
    return closed
  },

  async sweep({ now = Date.now() }: { now?: number } = {}): Promise<void> {
    await db.deleteFrom('task').where('closed_at', '<', new Date(now - KEPT_DAYS * DAY_MS)).execute()
  },
}

export const PR_FAILS = 30
export const FRESH_POLL_MS = 2 * 60_000
export const OLD_POLL_MS = 15 * 60_000

async function seen({ agentId, url, next }: { agentId: string; url: string; next: PrCheck }): Promise<string | undefined> {
  const pr = parsePr(url)
  const rows = await db.selectFrom('task_pr').innerJoin('task', 'task.id', 'task_pr.task_id').select(['task.id', 'task.title', 'task_pr.state'])
    .where('task.agent_id', '=', agentId).where('task_pr.url', '=', pr.url).execute()
  const moved: string[] = []
  for (const row of rows.filter((each) => each.state !== next.state)) {
    const outcome = await taskService.checked({ taskId: row.id, url: pr.url, next })
    if (outcome) moved.push(`${row.id} "${row.title}" to ${STATE_NAMES[outcome.to]}`)
  }
  return moved.length ? `OpenHut moved your task ${moved.join(', ')}.` : undefined
}

async function detailOf(row: TaskRow): Promise<TaskDetail> {
  const prs = (await prsOf([row.id])).get(row.id) ?? []
  const activity = await db.selectFrom('task_activity').selectAll().where('task_id', '=', row.id).orderBy('created_at').orderBy('id').execute()
  const issues = (await issuesOf([row.id])).get(row.id) ?? []
  return { ...taskOf({ row, prs, issues, names: await namesOf() }), activity: activity.map(activityOf) }
}

