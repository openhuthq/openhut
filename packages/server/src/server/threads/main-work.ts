import { sql } from 'kysely'
import type { Routine } from '@openhut/common/routines/routine.ts'
import type { ChatMessage, Command } from '@openhut/common/threads/thread.ts'
import { replyOf, replyText, type Turn } from '@openhut/common/threads/reply.ts'
import { db } from '../platform/db.ts'

const PREFIX = 'main-work:'
const COPY = '-main'
// These tell what happened later, not what the work itself led to.
const NEWS = ['progress', 'webhook']
const LOG = ['reasoning', 'data-work', 'data-calls', 'step-start']
type Entry = { id: string; message: { role: string; metadata?: unknown } }
const meta = (entry: Entry) => (entry.message.metadata ?? {}) as Record<string, unknown>

function receipts(history: Entry[], botId: string) {
  const ids = new Set<string>()
  for (const entry of history) {
    const { mainAnswers, agentId } = meta(entry)
    if (entry.message.role !== 'assistant' || (agentId ?? botId) !== botId || !Array.isArray(mainAnswers)) continue
    for (const id of mainAnswers) if (typeof id === 'string') ids.add(id)
  }
  return ids
}

// The chat engine processes one occurrence at a time. Background work never
// advances the cursor that covers a person's messages.
export const mainTurns = {
  occurrence: (routineId: string, at: Date) => 'ru_' + routineId + '_' + at.getTime().toString(36),
  routineOf: (work = '') => /^ru_(rt_[a-z0-9]+)_/.exec(work)?.[1],
  key: (work: string) => PREFIX + work,
  workOf: (key?: string | null) => key?.startsWith(PREFIX) ? key.slice(PREFIX.length) : undefined,
  routineRuns,

  // A later review can arrive in a new Main after the original chat was settled.
  async taskAnswer(botId: string, taskId: string, root: string) {
    const rows = await db.selectFrom('message as m').select('m.body')
      .where(eb => eb.or([eb('m.thread_id', '=', botId), eb('m.thread_id', 'in',
        eb.selectFrom('thread').select('id').where('agent_id', '=', botId).where('key', 'like', 'main:%'))]))
      .where(sql<string>`m.body::json #>> '{metadata,taskId}'`, '=', taskId).orderBy('m.id', 'desc').execute()
    for (const row of rows) {
      const message = JSON.parse(row.body) as ChatMessage
      const data = meta({ id: message.id, message })
      if (message.role !== 'assistant' || data.privateDraft || data.silent || data.notice || data.failed || data.stopped) continue
      if (data.answered === root || data.mainWork || (Array.isArray(data.answers) && data.answers.includes(root))) return replyText(message.parts).trim()
    }
  },

  copyOf({ reply, taskId, lead, notice, turns }: { reply: ChatMessage; taskId: string; lead: string; notice?: string; turns?: Turn[] }): ChatMessage | undefined {
    const { agentId, personId, by, failed, stopped, missing } = meta({ id: reply.id, message: reply })
    const { reply: last } = replyOf(reply.parts)
    const answer = failed || stopped ? reply.parts : last.filter((part) => !LOG.includes(part.type))
    const spoken = answer.length ? answer : reply.parts.filter((part) => part.type === 'text' && typeof part.text === 'string' && !!part.text.trim()).slice(-1)
    // A run is in the reply from where it started, which is before the answer.
    const runs = failed || stopped ? [] : reply.parts.slice(0, -last.length || undefined).filter(({ type }) => type === 'data-runs')
    const parts = [...runs, ...spoken, ...notice ? [{ type: 'text', text: `\n\n${notice}` }] : []]
    if (!parts.length && !stopped) return undefined
    return { id: mainTurns.copyId(reply.id), role: 'assistant', parts, metadata: { ...agentId !== lead && { agentId }, mainWork: taskId, mainAnswers: [], taskId, fileThreadId: taskId, personId, by, failed, stopped, missing, turns } }
  },

  copyId: (id: string) => id + COPY,
  copiedFrom: (id = '') => id.endsWith(COPY) ? id.slice(0, -COPY.length) : undefined,

  background(entry: Entry) {
    return typeof meta(entry).mainWork === 'string'
  },

  // Main has nothing to report until the command or worker it started for this work is done and its result was read.
  async goesOn({ botId, work, history, answered = [] }: { botId: string; work: string; history: Entry[]; answered?: string[] }) {
    return mainTurns.open(history, botId).some(e => meta(e).mainWork === work && !answered.includes(e.id)) || (await workersOf(botId)).has(work)
  },

  fallback(waiting: Entry[], { failed, approval }: { failed: boolean; approval: boolean }) {
    if (approval) return 'I need your answer before I can continue.'
    if (failed) return 'I could not finish reviewing this work. Check the error before retrying.'
    const states = waiting.map(e => meta(e).state)
    if (states.every((s) => s === 'routine' || s === 'webhook')) return
    if (states.includes('progress')) return 'A tracked pull request changed. Ask me what changed.'
    if (states.includes('followup')) return 'The follow-up is done. Ask me how it went.'
    if (states.includes('decision')) return 'I have your answer. Ask me what happened next.'
    const status = states.includes('failed') ? 'Some background work failed.' : states.includes('paused') ? 'Some background work paused.' : 'The background work is done.'
    return status + ' Ask me how it went.'
  },

  open<T extends Entry>(history: T[], botId: string): T[] {
    const done = receipts(history, botId)
    return history.filter(e => e.message.role === 'user' && mainTurns.background(e) && !meta(e).overheard && !done.has(e.id))
  },

  running<T extends Entry>(history: T[], botId: string): T[] {
    return mainTurns.open(history, botId).filter(e => meta(e).state === 'running' && !meta(e).privateDraft)
  },

  commands(history: Entry[], botId: string): Command[] {
    return mainTurns.running(history, botId).map(e => ({ id: e.id, title: String(meta(e).doing || 'Command'), startedAt: time(e.id) }))
  },

  pending<T extends Entry>(history: T[], botId: string): T[] {
    const pending = mainTurns.open(history, botId).filter(e => meta(e).state !== 'running')
    return pending.length ? pending.filter((e) => meta(e).mainWork === meta(pending[0]).mainWork) : []
  },

  receipt(waiting: Entry[]) {
    const mainWork = waiting.length ? meta(waiting[0]).mainWork : undefined
    if (typeof mainWork === 'string') return { mainWork, routine: mainTurns.routineOf(mainWork), mainAnswers: waiting.map((e) => e.id), ...waiting.every((e) => NEWS.includes(String(meta(e).state))) && { news: true } }
  },

  alreadySaved(history: Entry[], botId: string, ids: string[]) {
    const done = receipts(history, botId)
    return ids.some((id) => done.has(id))
  },
}

type Run = NonNullable<Routine['last']> & { answeredAt?: string; active?: boolean }
type Message = { id: string; message: ChatMessage }
const time = (id: string) => new Date(parseInt(id.slice(4, 13), 36) || 0).toISOString()

function outcome(at: string, reply?: Message): Run {
  if (!reply) return { at, status: 'open', text: null }
  const { failed, stopped, silent } = meta(reply)
  const status = failed || stopped ? 'failed' : silent ? 'quiet' : 'told'
  return { at, status, answeredAt: time(reply.id), text: silent ? null : replyText(reply.message.parts).slice(0, 2000) }
}

async function workersOf(botId: string) {
  const running = await db.selectFrom('delegation as d').innerJoin('thread as t', 't.id', 'd.parent_id')
    .select(['t.id', 't.key']).where('d.lead_id', '=', botId).where('t.agent_id', '=', botId).where('d.status', '=', 'working').execute()
  return new Set(running.map(row => mainTurns.workOf(row.key) ?? row.id))
}

// Main can be settled between runs. Read by occurrence across active and saved
// chats, and keep receipts from pre-Main schedules in their original threads.
async function routineRuns({ id, agent_id: botId }: { id: string; agent_id: string }): Promise<Run[]> {
  const busy = await workersOf(botId)
  const requests = await db.selectFrom('ask').select('wake_id').where('agent_id', '=', botId).where('wake_id', 'is not', null)
    .where(eb => eb.or([eb('status', '=', 'open'), eb.and([eb('told', '=', false), eb('status', 'in', ['done', 'declined', 'expired'])])])).execute()
  const approvals = new Set(requests.map(row => row.wake_id))
  const rows = await db.selectFrom('message as m').select(['m.thread_id', 'm.id', 'm.body'])
    .where(eb => eb.or([eb('m.thread_id', '=', botId), eb('m.thread_id', 'in',
      eb.selectFrom('thread').select('id').where('agent_id', '=', botId).where('channel', '=', 'web'))]))
    .where(sql<string>`m.body::json #>> '{metadata,routine}'`, '=', id).orderBy('m.id').execute()
  const groups = new Map<string, Message[]>()
  const results: Run[] = []
  for (const row of rows) {
    const entry = { id: row.id, message: JSON.parse(row.body) as ChatMessage }
    const data = meta(entry)
    const { mainWork: work } = data
    if (typeof work === 'string') {
      const group = groups.get(work) ?? []
      group.push(entry)
      groups.set(work, group)
    } else if (entry.message.role === 'user') {
      const at = time(row.id)
      if (data.outcome) results.push({ at, ...data.outcome as Pick<Run, 'status' | 'text'> })
      else {
        const reply = await db.selectFrom('message').select(['id', 'body']).where('thread_id', '=', row.thread_id)
          .where(sql<string>`body::json #>> '{metadata,answered}'`, '=', row.id)
          .where(sql<string>`coalesce(body::json #>> '{metadata,agentId}', ${botId})`, '=', botId)
          .orderBy('id').executeTakeFirst()
        results.push(outcome(at, reply && { id: reply.id, message: JSON.parse(reply.body) as ChatMessage }))
      }
    }
  }
  for (const [work, group] of groups) {
    const start = group.find(entry => meta(entry).state === 'routine')
    if (!start) continue
    const working = busy.has(work) || !!mainTurns.open(group, botId).length
    const waiting = !working && group.some(entry => approvals.has(entry.id))
    const run = outcome(time(start.id), working ? undefined : group.findLast(entry => entry.message.role === 'assistant'))
    results.push({ ...run, ...waiting && { status: 'open', waiting }, active: working || waiting })
  }
  return results.sort((a, b) => a.at.localeCompare(b.at))
}
