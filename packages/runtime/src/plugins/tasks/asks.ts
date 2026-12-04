import type { Selectable } from 'kysely'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, listen, log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { Origin } from '../../server/inbox/routines.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import type { Caller } from '../../server/team/identity.ts'
import { addActivity, agentBy, changed, move, prsOf, settle, userBy, type TaskRow } from './service.ts'

const CHANGES = new Set(['ask.created', 'ask.done', 'ask.declined', 'ask.expired'])
const ANSWER_MAX = 280
let queue = Promise.resolve()

type AskRow = Selectable<Database['ask']>

export const taskAsks = {
  async tasksOf(askIds: string[]): Promise<Map<string, { id: string; title: string }>> {
    const rows = askIds.length ? await db.selectFrom('task_ask').innerJoin('task', 'task.id', 'task_ask.task_id').select(['task_ask.ask_id', 'task.id', 'task.title']).where('task_ask.ask_id', 'in', askIds).execute() : []
    return new Map(rows.map(({ ask_id: askId, ...task }) => [askId, task]))
  },

  async follow({ askId, actor }: { askId: string; actor?: Caller }): Promise<void> {
    const ask = await db.selectFrom('ask').selectAll().where('id', '=', askId).executeTakeFirst()
    if (!ask) return
    if (ask.status === 'open') await opened(ask)
    else await closed({ ask, actor })
  },

  start(): void {
    const next = (input: { askId: string; actor?: Caller }) => {
      queue = queue.then(() => taskAsks.follow(input)).catch((err: unknown) => log.warn({ event: 'tasks.ask_failed', ask: input.askId, error: messageOf(err) }))
    }
    listen(({ name, target, actor }) => {
      if (target && CHANGES.has(name)) next({ askId: target.id, actor: actor as Caller | undefined })
    })
    void db.selectFrom('task_ask').innerJoin('ask', 'ask.id', 'task_ask.ask_id').select('ask.id').where('task_ask.answered', '=', false).where('ask.status', '!=', 'open').execute()
      .then((rows) => rows.forEach((row) => next({ askId: row.id })))
      .catch((err: unknown) => log.warn({ event: 'tasks.asks_catch_up_failed', error: messageOf(err) }))
  },
}

async function opened(ask: AskRow): Promise<void> {
  if ((await taskAsks.tasksOf([ask.id])).size) return
  const row = await taskFor(ask)
  if (!row) return
  await db.insertInto('task_ask').values({ ask_id: ask.id, task_id: row.id }).execute()
  if (row.state !== 'blocked') await move({ row, state: 'blocked', blockedOn: ask.title, by: await agentBy(ask.agent_id) })
  changed({ agentId: ask.agent_id, id: row.id })
  emit({ name: 'ask.linked', target: { type: 'ask', id: ask.id, agentId: ask.agent_id } })
}

async function closed({ ask, actor }: { ask: AskRow; actor?: Caller }): Promise<void> {
  const link = await db.updateTable('task_ask').set({ answered: true }).where('ask_id', '=', ask.id).where('answered', '=', false).returning('task_id').executeTakeFirst()
  if (!link) return
  const row = await db.selectFrom('task').selectAll().where('id', '=', link.task_id).executeTakeFirstOrThrow()
  const by = actor ? await userBy(actor) : await agentBy(ask.agent_id)
  if (ask.status !== 'expired') await addActivity({ taskId: row.id, by, kind: 'note', text: answerOf(ask) })
  if (row.state === 'blocked') await move({ row, ...await stateAfter(row), by })
  changed({ agentId: ask.agent_id, id: row.id })
}

async function stateAfter(row: TaskRow): Promise<{ state: 'blocked' | 'review' | 'doing'; blockedOn?: string }> {
  const other = await db.selectFrom('task_ask').innerJoin('ask', 'ask.id', 'task_ask.ask_id').select('ask.title').where('task_ask.task_id', '=', row.id).where('ask.status', '=', 'open').orderBy('ask.created_at').executeTakeFirst()
  if (other) return { state: 'blocked', blockedOn: other.title }
  return { state: settle((await prsOf([row.id])).get(row.id) ?? [])?.state === 'review' ? 'review' : 'doing' }
}

function answerOf(ask: AskRow): string {
  const said = ask.note?.replace(/\s+/g, ' ').trim() ?? ''
  const short = said.length > ANSWER_MAX ? `${said.slice(0, ANSWER_MAX).trimEnd()}…` : said
  if (ask.status === 'done') return short ? `**${ask.title}**\n\n${short}` : `Approved: ${ask.title}`
  return `Not approved: ${ask.title}${short && `. ${short}`}`
}

async function taskFor(ask: AskRow): Promise<TaskRow | undefined> {
  const origin = Origin.parse(JSON.parse(ask.origin))
  const threadId = await threadService.threadOfOrigin({ agentId: ask.agent_id, origin })
  const [rows, waiting] = await Promise.all([
    db.selectFrom('task').selectAll().where('agent_id', '=', ask.agent_id).where('state', 'in', ['doing', 'blocked', 'review']).execute(),
    db.selectFrom('task_ask').innerJoin('ask', 'ask.id', 'task_ask.ask_id').select('task_ask.task_id').where('ask.agent_id', '=', ask.agent_id).where('ask.status', '=', 'open').execute(),
  ])
  const asked = new Set(waiting.map((each) => each.task_id))
  const doing = rows.filter((row) => row.state === 'doing' || asked.has(row.id))
  const here = rows.filter((row) => threadId ? row.thread_id === threadId : row.origin !== null && placeKey(Origin.parse(JSON.parse(row.origin))) === placeKey(origin))
  return only(doing.filter((row) => here.includes(row))) ?? only(here) ?? only(doing)
}

const placeKey = ({ platform, chat_id: chat, thread_id: thread }: Origin): string => JSON.stringify([platform, chat, thread ?? null])

const only = <T>(rows: T[]): T | undefined => rows.length === 1 ? rows[0] : undefined
