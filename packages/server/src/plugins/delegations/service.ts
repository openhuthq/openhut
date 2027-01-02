import { sql, type Kysely } from 'kysely'
import type { Coder } from '@openhut/common/bots/bot.ts'
import type { Delegation, StartedRun } from '@openhut/common/threads/delegation.ts'
import type { Thread } from '@openhut/common/threads/thread.ts'
import { main } from '../inbox/main.ts'
import { inbox } from '../inbox/inbox.ts'
import { chat } from '../chat/flush.ts'
import { runOf, runs, spent, type Run } from '../coders/run.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import type { Caller } from '../../server/team/identity.ts'
import { personName } from '../../server/team/people.ts'
import { threadService } from '../../server/threads/thread-service.ts'

export async function migrate(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists delegation (thread_id text primary key, parent_id text not null, lead_id text not null references agent(id) on delete cascade,
    created_at timestamptz not null default now(), coder text, cwd text, flags text not null default '[]', session text not null default '',
    private_draft boolean not null default false, status text, outcome text, reply_id text, read_to integer not null default 0, restarts integer not null default 0, answered_at timestamptz not null default now(), finished_at timestamptz)`.execute(db)
  await sql`create index if not exists delegation_parent on delegation (parent_id)`.execute(db)
  await sql`create index if not exists delegation_working on delegation (status) where status = 'working'`.execute(db)
  for (const old of ['coder_note', 'coder_run', 'subagent']) await sql`drop table if exists ${sql.table(old)}`.execute(db)
}

type State = Delegation['state']
const PROGRESS: Record<string, State> = { needs_you: 'needs', blocked: 'blocked', working: 'working', in_review: 'review', done: 'done' }
const STATUS: Record<string, State> = { needs: 'needs', failed: 'blocked', stopped: 'blocked', working: 'working', done: 'done' }
const stateOf = (thread: Thread): State => thread.progress ? PROGRESS[thread.progress.state] ?? 'working' : STATUS[thread.status ?? 'done'] ?? 'done'
const stepsOf = (thread: Thread): Delegation['steps'] => {
  const steps = thread.progress?.steps ?? []
  if (!steps.length) return undefined
  return { done: steps.filter((step) => step.done).length, total: steps.length, now: thread.progress?.waitingOn ?? steps.find((step) => !step.done)?.text ?? null }
}

async function tell({ botId, parentId, id, text, person }: { botId: string; parentId: string; id: string; text: string; person?: boolean }): Promise<void> {
  const { name } = await db.selectFrom('agent').select('name').where('id', '=', botId).executeTakeFirstOrThrow()
  await inbox.receive({ botId, where: id, said: [{ ref: threadService.newMessageId(), at: new Date(), author: name, text, meta: { asked: { agentId: botId, threadId: parentId, ...person && { person } } } }] })
}

const SAME_SESSION_MS = 24 * 60 * 60_000
// The reply that asked shows the run from here on.
type OnStart = (run: StartedRun) => void
const RESULT = 'The result comes back to your chat, or to the channel that asked.'

export const delegations = {
  async run({ botId, parentId, coder, brief, title, cwd, flags, privateDraft, onStart }: { privateDraft?: boolean; botId: string; parentId: string; coder: Coder; brief: string; title: string; cwd: string; flags: string[]; onStart?: OnStart }): Promise<string> {
    const id = await runs.start({ botId, parentId, coder, title, cwd, flags, privateDraft })
    onStart?.({ id, coder, title })
    await tell({ botId, parentId, id, text: brief })
    const row = await runOf({ threadId: id })
    if (row?.status === 'failed') return `It didn't start: ${(await threadService.whereOf(id)).title} (${id}) failed. Review the failure report before retrying.`
    return `It's working in thread ${id}. ${RESULT} End your turn without polling. In the app the person sees that it's working, so don't announce it.`
  },

  async carryOn({ botId, parentId, coder, brief, privateDraft, person, fresh, onStart }: { privateDraft?: boolean; person?: boolean; fresh?: boolean; onStart?: OnStart; botId: string; parentId: string; coder: Coder; brief: string }): Promise<string | undefined> {
    const [last, other] = await db.selectFrom('delegation').select(['thread_id', 'status', 'restarts'])
      .where('parent_id', '=', parentId).where('private_draft', '=', !!privateDraft).where('lead_id', '=', botId).where('coder', '=', coder)
      .where((eb) => eb.or([eb('status', '=', 'working'), eb('finished_at', '>=', new Date(Date.now() - SAME_SESSION_MS))]))
      .orderBy(eb => eb('status', '=', 'working'), 'desc')
      .orderBy('created_at', 'desc').limit(2).execute()
    const failing = last?.status === 'failed' || (last?.status === 'paused' && last.restarts > 0)
    if (fresh && (person || !failing)) return undefined
    if (other?.status === 'working') return 'Several workers match this task. Check their titles and use the specific worker id, or ask which one to continue.'
    return last && delegations.steer({ botId, id: last.thread_id, message: brief, person, onStart })
  },

  async steer({ botId, id, message, privateDraft, person, origin, onStart }: { privateDraft?: boolean; person?: boolean; onStart?: OnStart; botId: string; id: string; message?: string; origin?: unknown }): Promise<string> {
    const row = await db.selectFrom('thread').leftJoin('delegation', 'delegation.thread_id', 'thread.id').select(['thread.title', 'thread.progress_state', 'thread.waiting_on', 'thread.steps', 'delegation.parent_id', 'delegation.coder', 'delegation.restarts', 'delegation.status'])
      .where('thread.id', '=', id).where('thread.agent_id', '=', botId).executeTakeFirst()
    if (!row) return `You have no thread ${id}.`
    if (message) {
      if (!person && spent({ restarts: row.restarts ?? 0, status: row.status })) return `Not sent: "${row.title}" tried twice more on its own and stopped again. Tell the person what keeps failing and ask if it should try again.`
      if (origin && row.parent_id?.startsWith('th_')) await threadService.takeOn({ botId, origin, task: row.parent_id })
      // A resumed coder retains the previous turns in its session.
      if (privateDraft && row.parent_id) await db.updateTable('delegation').set({ private_draft: true }).where('lead_id', '=', botId).where('thread_id', '=', id).execute()
      if (row.coder) onStart?.({ id, coder: row.coder as Coder, title: row.title })
      if (row.parent_id) await tell({ botId, parentId: row.parent_id, id, text: message, person })
      else if (await main.owns(botId, id)) {
        await main.receive({ kind: 'followup', botId, taskId: id, ref: threadService.newMessageId(), at: new Date(), text: `Continue "${row.title}". ${message}` })
      } else {
        await inbox.receive({ botId, where: id, said: [{ ref: threadService.newMessageId(), at: new Date(), author: 'OpenHut', text: message, meta: { wake: true, silent: true } }] })
      }
      return `Sent to "${row.title}". ${RESULT} End your turn without polling.`
    }
    const steps = (row.steps as { text: string; done: boolean }[] | null) ?? []
    return [`"${row.title}": ${row.progress_state ?? 'no progress yet'}${row.waiting_on ? `, waiting on ${row.waiting_on}` : ''}`, ...steps.map((step) => `${step.done ? '[x]' : '[ ]'} ${step.text}`)].join('\n')
  },

  async stop({ botId, id }: { botId: string; id: string }): Promise<string> {
    const run = await runOf({ threadId: id, botId })
    if (run) return runs.stop({ row: run })
    await threadService.stop({ actor: await botService.ownerOf({ id: botId }), id, byBot: true })
    return 'Stopped it. Send it a message with id to carry on.'
  },

  async stopRuns({ actor, id }: { actor: Caller; id: string }): Promise<void> {
    if (!id.startsWith('th_')) return
    const rows = await db.selectFrom('delegation').selectAll()
      .where('coder', 'is not', null).where('status', '=', 'working').where((eb) => eb.or([eb('thread_id', '=', id), eb('parent_id', '=', id)])).execute()
    if (!rows.length) return
    const person = await personName(actor)
    for (const run of rows) {
      await botService.requireUse({ actor, id: run.lead_id })
      await runs.stop({ row: run as Run, by: person })
    }
    const threadId = rows[0].parent_id
    if (!(await threadService.whereOf(threadId)).place) return
    const { title } = await threadService.view({ actor, id })
    await threadService.note({ threadId, id: threadService.newMessageId(), text: `${person.split('@')[0]} stopped "${title}".` })
    await chat.flush(threadId)
  },

  async startedSince({ parentIds, since }: { parentIds: string[]; since: Date }): Promise<{ type: 'data-runs'; data: StartedRun[] } | undefined> {
    const rows = await db.selectFrom('delegation').innerJoin('thread', 'thread.id', 'delegation.thread_id').select(['delegation.thread_id', 'delegation.coder', 'thread.title'])
      .where('delegation.parent_id', 'in', parentIds).where('delegation.coder', 'is not', null)
      .where((eb) => eb.or([eb('delegation.created_at', '>=', since), eb.exists(eb.selectFrom('message').select('message.id').whereRef('message.thread_id', '=', 'delegation.thread_id')
        .where('message.created_at', '>=', since).where(sql<string>`message.body::jsonb #>> '{metadata,asked,threadId}'`, '=', eb.ref('delegation.parent_id')))]))
      .orderBy('delegation.created_at').execute()
    return rows.length ? { type: 'data-runs', data: rows.map((row) => ({ id: row.thread_id, coder: row.coder as Coder, title: row.title })) } : undefined
  },

  async list({ actor, parentId }: { actor: Caller; parentId: string }): Promise<Delegation[]> {
    await botService.get({ actor, id: (await threadService.whereOf(parentId)).agentId })
    const rows = await db.selectFrom('delegation').select(['thread_id', 'coder']).where('parent_id', '=', parentId).where('coder', 'is not', null).execute()
    if (!rows.length) return []
    const byId = new Map(rows.map((row) => [row.thread_id, row]))
    return (await threadService.list({ actor, ids: [...byId.keys()] })).flatMap((thread): Delegation[] => {
      const row = byId.get(thread.id)
      if (!row) return []
      return [{ id: thread.id, object: 'delegation', activeWork: thread.activeWork, to: row.coder as Coder, title: thread.title, lead: thread.lead, state: stateOf(thread), steps: stepsOf(thread), updatedAt: thread.updatedAt }]
    })
  },
}
