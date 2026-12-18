import { sql, type Kysely } from 'kysely'
import type { Coder } from '@openhut/common/agents/agent.ts'
import type { Delegation, StartedRun } from '@openhut/common/threads/delegation.ts'
import type { Thread } from '@openhut/common/threads/thread.ts'
import { inbox } from '../inbox/inbox.ts'
import { runOf, runs } from '../coders/run.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import type { Caller } from '../../server/team/identity.ts'
import { APP_ORIGIN, threadService, titleOf } from '../../server/threads/thread-service.ts'

export async function migrate(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists delegation (thread_id text primary key, parent_id text not null, lead_id text not null references agent(id) on delete cascade,
    settled_at timestamptz, created_at timestamptz not null default now(), coder text, cwd text, flags text not null default '[]', session text not null default '',
    status text, outcome text, reply_id text, read_to integer not null default 0, restarts integer not null default 0, answered_at timestamptz not null default now(), finished_at timestamptz)`.execute(db)
  await sql`create index if not exists delegation_parent on delegation (parent_id)`.execute(db)
  await sql`create index if not exists delegation_working on delegation (status) where status = 'working'`.execute(db)
  for (const old of ['coder_note', 'coder_run', 'subagent']) await sql`drop table if exists ${sql.table(old)}`.execute(db)
}

type State = Delegation['state']
const PROGRESS: Record<string, State> = { needs_you: 'needs', working: 'working', in_review: 'review', done: 'done' }
const STATUS: Record<string, State> = { needs: 'needs', failed: 'needs', stopped: 'needs', working: 'working', done: 'done' }
const stateOf = (thread: Thread): State => thread.progress ? PROGRESS[thread.progress.state] ?? 'working' : STATUS[thread.status ?? 'done'] ?? 'done'
const stepsOf = (thread: Thread): Delegation['steps'] => {
  const steps = thread.progress?.steps ?? []
  if (!steps.length) return undefined
  return { done: steps.filter((step) => step.done).length, total: steps.length, now: thread.progress?.waitingOn ?? steps.find((step) => !step.done)?.text ?? null }
}

export const DELEGATED = '_From the parent chat. Call update_thread first with your steps, and tick each one off as you finish it. Screenshots, mocks and reports go in a page with publish_artifact, never only in a branch or a file path, so the person can see them. Your last reply is the result in at most five lines, with the page linked._'

async function tell({ agentId, parentId, id, text }: { agentId: string; parentId: string; id: string; text: string }): Promise<void> {
  const [asker, row] = await Promise.all([
    db.selectFrom('agent').select('name').where('id', '=', agentId).executeTakeFirst(),
    db.selectFrom('delegation').select('lead_id').where('thread_id', '=', id).executeTakeFirstOrThrow(),
  ])
  await inbox.receive({ agentId: row.lead_id, where: id, said: [{ ref: `${parentId}:${Date.now()}`, at: new Date(), author: asker?.name ?? 'Your main agent', text, meta: { asked: { agentId, threadId: parentId } } }] })
}

export const delegations = {
  async start({ agentId, parentId, leadId, brief, title = titleOf({ text: brief, names: [] }) }: { agentId: string; parentId: string; leadId: string; brief: string; title?: string }): Promise<{ id: string; title: string }> {
    const id = await threadService.open({ agentId: leadId, key: `subagent:${parentId}:${Date.now()}`, title, origin: APP_ORIGIN })
    await db.insertInto('delegation').values({ thread_id: id, parent_id: parentId, lead_id: leadId }).onConflict((conflict) => conflict.column('thread_id').doNothing()).execute()
    await tell({ agentId, parentId, id, text: `${brief}\n\n${DELEGATED}` })
    return { id, title }
  },

  async run({ agentId, parentId, coder, brief, title, cwd, flags }: { agentId: string; parentId: string; coder: Coder; brief: string; title: string; cwd: string; flags: string[] }): Promise<string> {
    const id = await runs.start({ agentId, parentId, coder, brief, title, cwd, flags })
    await tell({ agentId, parentId, id, text: brief })
    const row = await runOf({ threadId: id })
    if (row?.status === 'failed') return `It didn't start: ${(await threadService.whereOf(id)).title} (${id}) failed. Its thread says why.`
    return `It's working in thread ${id}, which shows as a card under your reply and updates by itself. You'll get a message here when it finishes. Don't wait, sleep or poll: tell the person it's started and end your turn.`
  },

  async matchingThread({ parentId, leadId, title }: { parentId: string; leadId: string; title: string }): Promise<string[]> {
    const matches = await db.selectFrom('delegation').innerJoin('thread', 'thread.id', 'delegation.thread_id').select('thread.id')
      .where('delegation.parent_id', '=', parentId).where('delegation.lead_id', '=', leadId).where('delegation.coder', 'is', null)
      .where('thread.title', '=', title).where('thread.archived_at', 'is', null).limit(2).execute()
    return matches.map(({ id }) => id)
  },

  async carryOn({ agentId, parentId, coder, brief }: { agentId: string; parentId: string; coder: Coder; brief: string }): Promise<string | undefined> {
    const last = await db.selectFrom('delegation').innerJoin('thread', 'thread.id', 'delegation.thread_id').select('delegation.thread_id')
      .where('delegation.parent_id', '=', parentId).where('delegation.coder', '=', coder).where('thread.archived_at', 'is', null)
      .orderBy('delegation.created_at', 'desc').executeTakeFirst()
    return last && delegations.steer({ agentId, parentId, id: last.thread_id, message: brief })
  },

  async steer({ agentId, parentId, id, message }: { agentId: string; parentId: string; id: string; message?: string }): Promise<string> {
    const row = await db.selectFrom('delegation').innerJoin('thread', 'thread.id', 'delegation.thread_id').select(['thread.title', 'thread.progress_state', 'thread.waiting_on', 'thread.steps'])
      .where('delegation.thread_id', '=', id).where('delegation.parent_id', '=', parentId).executeTakeFirst()
    if (!row) return `There's nothing ${id} you delegated from this chat.`
    if (message) {
      await tell({ agentId, parentId, id, text: message })
      return `Sent to "${row.title}". Its reply comes here. Don't wait or poll: end your turn.`
    }
    const steps = (row.steps as { text: string; done: boolean }[] | null) ?? []
    return [`"${row.title}": ${row.progress_state ?? 'no progress yet'}${row.waiting_on ? `, waiting on ${row.waiting_on}` : ''}`, ...steps.map((step) => `${step.done ? '[x]' : '[ ]'} ${step.text}`)].join('\n')
  },

  async stop({ agentId, id }: { agentId: string; id: string }): Promise<string> {
    const run = await runOf({ threadId: id, agentId })
    if (run) return runs.stop(run)
    await threadService.stop({ actor: await agentService.ownerOf({ id: agentId }), id })
    return 'Stopped it. Send it a message with id to carry on.'
  },

  async startedSince({ parentId, since }: { parentId: string; since: Date }): Promise<{ type: 'data-runs'; data: StartedRun[] } | undefined> {
    const rows = await db.selectFrom('delegation').innerJoin('thread', 'thread.id', 'delegation.thread_id').select(['delegation.thread_id', 'delegation.coder', 'thread.title'])
      .where('delegation.parent_id', '=', parentId).where('delegation.coder', 'is not', null)
      .where((eb) => eb.or([eb('delegation.created_at', '>=', since), eb.exists(eb.selectFrom('message').select('message.id').whereRef('message.thread_id', '=', 'delegation.thread_id')
        .where('message.created_at', '>=', since).where(sql<string>`message.body::jsonb #>> '{metadata,asked,threadId}'`, '=', parentId))]))
      .orderBy('delegation.created_at').execute()
    return rows.length ? { type: 'data-runs', data: rows.map((row) => ({ id: row.thread_id, coder: row.coder as Coder, title: row.title })) } : undefined
  },

  async list({ actor, parentId }: { actor: Caller; parentId: string }): Promise<Delegation[]> {
    await agentService.get({ actor, id: (await threadService.whereOf(parentId)).agentId })
    const rows = await db.selectFrom('delegation').select(['thread_id', 'coder']).where('parent_id', '=', parentId).execute()
    if (!rows.length) return []
    const byId = new Map(rows.map((row) => [row.thread_id, row]))
    return (await threadService.list({ actor, runs: true })).flatMap((thread): Delegation[] => {
      const row = byId.get(thread.id)
      if (!row) return []
      return [{ id: thread.id, object: 'delegation', to: (row.coder as Coder | null) ?? 'thread', title: thread.title, lead: thread.lead, state: stateOf(thread), steps: stepsOf(thread), updatedAt: thread.updatedAt }]
    })
  },
}
