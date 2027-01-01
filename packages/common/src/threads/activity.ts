import { isCoder, type Coder } from '../bots/coder.ts'
import type { LiveBotBoard } from '../live.ts'
import type { StartedRun } from './delegation.ts'
import { sentAt } from './days.ts'
import { workLine } from './destination.ts'
import { plainLine, sinceOf } from './reply.ts'
import type { ChatMessage, Thread } from './thread.ts'

// A run can be referenced again on every follow-up. Keep one timeline per execution.
export function activityRuns(messages: ChatMessage[], saved: StartedRun[] = []) {
  const runs = new Map<string, StartedRun>()
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    for (const part of message.parts) {
      if (part.type !== 'data-runs' || !Array.isArray(part.data)) continue
      for (const run of part.data) {
        if (typeof run?.id === 'string' && isCoder(run.coder) && typeof run.title === 'string') runs.set(run.id, run)
      }
    }
  }
  for (const run of saved) if (!runs.has(run.id)) runs.set(run.id, run)
  return [...runs.values()]
}

export type RunSpan = { from?: string; until?: string }

// A bot can send a run more work, and then a later reply names it again. Each reply shows what the run did until the next one.
export function runSpans(said: { id: string; parts: { type: string; data?: unknown }[]; metadata?: unknown }[]): Map<string, Record<string, RunSpan>> {
  const spans = new Map<string, Record<string, RunSpan>>()
  const last = new Map<string, { id: string; span: RunSpan }>()
  for (const message of said) {
    const { id } = message
    const since = sinceOf(message)
    for (const part of message.parts) {
      if (part.type !== 'data-runs' || !Array.isArray(part.data)) continue
      for (const run of part.data as StartedRun[]) {
        if (spans.get(id)?.[run.id]) continue
        const before = last.get(run.id)
        const from = before && before.id > since ? before.id : since
        if (before) before.span.until = from
        const span: RunSpan = before ? { from } : {}
        last.set(run.id, { id, span })
        spans.set(id, { ...spans.get(id), [run.id]: span })
      }
    }
  }
  return spans
}

type RunThread<M> = Pick<Thread, 'activeWork'> & { messages: M[] }

const workIn = (reply?: ChatMessage) => reply?.parts.find(({ type }) => type === 'data-work')?.data as { ms?: number; error?: string } | undefined

export function runWork<M extends ChatMessage>({ thread, span: { from = '', until } = {} }: { thread: RunThread<M> | undefined; span?: RunSpan }) {
  const replies = thread?.messages.filter(({ id, role, metadata }) => role === 'assistant' && !(metadata as { notice?: unknown } | undefined)?.notice && id >= from && (!until || id < until)) ?? []
  const last = replies.at(-1)
  const going = !!thread?.activeWork && (last ? (last.metadata as { working?: unknown } | undefined)?.working === true : !until)
  const ms = replies.reduce((sum, reply) => sum + (workIn(reply)?.ms ?? 0), 0)
  return { replies, going, ms, startedAt: replies[0] && sentAt(replies[0].id) }
}

export type RunState = 'working' | 'needs' | 'done' | 'failed' | 'stopped'
type Held = Parameters<typeof workLine>[0]

// How a run's row reads: how it stands, for how long, and its latest words. One that has just started (`fresh`) works before anything about it is here. Only the last reply that names a run says that it waits. An older one says how its own part ended.
export function runLine<M extends ChatMessage>({ thread, span, nameOf, fresh = false }: { fresh?: boolean; thread: RunThread<M> & Held['thread'] | undefined; span?: RunSpan } & Pick<Held, 'nameOf'>): ReturnType<typeof runWork<M>> & { state: RunState; detail: string } {
  const known = runWork({ thread, span })
  const work = { ...known, going: thread ? known.going : fresh }
  const line = thread && !work.going && !span?.until ? workLine({ thread, nameOf }) : undefined
  const words = work.replies.flatMap(({ parts }) => parts.flatMap(({ type, text }) => type === 'text' && typeof text === 'string' && text.trim() ? [text] : []))
  const says = { state: 'done' as RunState, detail: plainLine(words.at(-1) ?? '') }
  if (work.going) return { ...work, ...says, state: 'working' }
  const error = span?.until && workIn(work.replies.at(-1))?.error
  if (error === 'Stopped.') return { ...work, ...says, state: 'stopped' }
  if (error) return { ...work, state: 'failed', detail: error }
  if (line?.state === 'needs') return { ...work, ...says, state: 'needs', detail: line.text }
  if (line?.state !== 'stopped') return { ...work, ...says }
  if (thread?.status === 'stopped' || line.text === 'Stopped') return { ...work, state: 'stopped', detail: says.detail }
  return { ...work, state: 'failed', detail: line.reason ?? says.detail }
}

// What worked at the same time counts once: a run often starts while the bot still writes.
export function spentOn(runs: { startedAt?: number; ms: number }[]): number {
  let until = 0
  return runs.flatMap(({ startedAt, ms }) => startedAt && Number.isFinite(startedAt) ? [{ startedAt, ms }] : []).sort((a, b) => a.startedAt - b.startedAt).reduce((sum, { startedAt, ms }) => {
    const from = Math.max(until, startedAt)
    until = Math.max(until, startedAt + ms)
    return sum + Math.max(0, until - from)
  }, 0)
}

export function tookOf({ turns, runs }: Record<'turns' | 'runs', { startedAt?: number; ms: number }[]>): number {
  const unsaved = turns.filter(({ startedAt }) => !Number.isFinite(startedAt)).reduce((sum, { ms }) => sum + ms, 0)
  return unsaved + spentOn([...turns, ...runs])
}

const needsLook = (state: RunState) => state === 'failed' || state === 'needs'

// A long list shows the ones that need a look, then those at work, up to `limit`. A folded reply keeps only the first kind.
export function shownRuns<R extends { state: RunState }>({ runs, limit, folded }: { runs: R[]; limit: number; folded: boolean }): R[] {
  const others = [...runs.filter(({ state }) => state === 'working'), ...runs.filter(({ state }) => state === 'done' || state === 'stopped')]
  const kept = new Set(folded ? [] : others.slice(0, limit))
  return runs.filter((run) => needsLook(run.state) || kept.has(run))
}

// A job from the app that never wrote anything itself has nothing to show that the chat doesn't.
export const didMore = ({ replies, source }: Pick<Thread, 'replies' | 'source'>): boolean => !!replies || ['slack', 'telegram', 'discord'].includes(source)

type Parts = { type: string; text?: unknown; data?: unknown }[]

// The answer to a job is in the chat already, so what the job did leaves it out.
export function withoutAnswer<M extends { parts: Parts }>({ said, answer }: { said: M[]; answer: Parts }): M[] {
  const words = answer.map(({ text }) => typeof text === 'string' ? text : '').join('\n')
  const cards = new Set(answer.map(({ data }) => JSON.stringify(data)))
  const told = ({ type, text, data }: Parts[number]) => type === 'text' ? typeof text === 'string' && words.includes(text.trim()) : data !== undefined && cards.has(JSON.stringify(data))
  return said.map((message) => ({ ...message, parts: message.parts.filter((part) => !told(part)) })).filter(({ parts }) => parts.some(({ type }) => type !== 'data-step' && type !== 'step-start'))
}

export function executionError(error: string) {
  return error.startsWith("Didn't start:") ? 'Its computer didn’t start.' : error
}

export function executionSteps(thread: Pick<Thread, 'title' | 'progress'>) {
  return thread.progress?.steps.filter(step => !step.done || step.text !== thread.title) ?? []
}

type Task = Partial<Pick<Thread, 'waiting' | 'root' | 'startedBy'>> & Pick<Thread, 'id' | 'agentId' | 'title' | 'activeWork' | 'turns' | 'progress'>

export function mainTask(board: LiveBotBoard | undefined) {
  return board?.threads.find(t => t.id === board.id && t.agent.state !== 'idle')?.taskId
}

// Execution and attention are independent. Multiple executors serving one
// request have one task ID. Typing, unread messages and open PRs are not work,
// and the chat's own reply already shows under its question.
export function botActivity(bot: string, board: LiveBotBoard | undefined, threads: Task[]) {
  const tasks = threads.filter(t => t.agentId === bot)
  const starts: string[] = []
  const active = new Map<string, string | undefined>()
  const asking = new Map<string, string | undefined>()
  const began = new Map<string, string>()
  const workers = new Map<string, string[]>()
  const doing = new Map<string, string>()
  let checking: { title: string; startedAt?: string } | undefined
  for (const t of board?.threads ?? []) {
    if (t.agent.state === 'idle') continue
    const id = t.taskId ?? t.id.split('.')[0]!
    // The bot itself is on the job, like when it checks what Claude Code did and answers.
    const own = t.id.startsWith(`${bot}.`) ? t.agent.step || (t.agent.state === 'replying' ? 'Writing' : 'Thinking') : undefined
    if (id === bot) {
      if (own) checking = { title: own, ...t.startedAt && { startedAt: t.startedAt } }
      continue
    }
    const start = t.startedAt ?? tasks.find(task => task.id === t.id)?.turns.find(turn => turn.state === 'running')?.startedAt
    if (start) starts.push(start)
    if (start && !began.has(id)) began.set(id, start)
    active.set(id, t.agent.step || active.get(id))
    if (own) doing.set(id, own)
    else workers.set(id, [...workers.get(id) ?? [], t.id])
    asking.set(id, t.agent.answering?.at(-1) ?? asking.get(id))
  }
  // The board has this bot's own work. A teammate working on one of its jobs is on another board.
  for (const t of tasks) {
    const running = t.turns.some(turn => turn.state === 'queued' || !board || turn.agentId !== bot)
    if (t.id !== bot && !active.has(t.id) && (running || !board && t.activeWork)) active.set(t.id, undefined)
  }
  const waits = tasks.filter(t => t.waiting)
  const jobs = waits.filter(t => t.id !== bot)
  const idle = (jobs.length ? jobs : waits).filter(t => !active.has(t.id))
  const items = [...idle.map((t): [string, undefined] => [t.id, undefined]), ...active].map(([id, current]) => {
    const task = tasks.find(t => t.id === id)
    const step = task?.progress?.steps?.find(s => !s.done)?.text
    const waiting = task?.waiting === true && !active.has(id)
    const worker = task?.turns[0]?.agentId
    return {
      id, waiting, workers: workers.get(id) ?? [], title: id === bot ? 'This chat' : task?.title || 'Background work', detail: waiting ? 'Waiting for you' : current || step || 'Working',
      root: id === bot ? null : task?.root ?? null, askedBy: (id === bot ? undefined : task?.startedBy) ?? asking.get(id) ?? null, ...began.has(id) && { startedAt: began.get(id) }, ...doing.has(id) && { doing: doing.get(id) }, ...worker && worker !== bot && { teammate: worker },
    }
  }).sort((a, b) => Number(b.waiting) - Number(a.waiting) || (a.root ?? '').localeCompare(b.root ?? ''))
  const working = active.size ? `Working on ${active.size}` : undefined
  return { label: idle.length ? 'Waiting for you' : working, count: items.length, items, checking, startedAt: starts.sort()[0] }
}

type Job = { id: string; title: string; doing?: string; root: string | null; waiting: boolean; workers?: string[]; startedAt?: string; teammate?: string }

// A chat has one live line, there for as long as anything works. While no reply is being written, it is this one, for everything
// that runs in the background. A Claude Code, Codex or Gemini run that ends the chat shows in its reply (`job`). The header lists each of several.
export function liveBelow({ commands = [], jobs, checking, bot, said }: { commands?: { title: string; startedAt?: string }[]; jobs: Job[]; checking?: { title: string; startedAt?: string }; bot: string; said: (Said & { parts: { type: string; data?: unknown }[] })[] }): Pick<Job, 'title' | 'startedAt' | 'teammate'> & { own?: boolean; job?: string } | undefined {
  const shown = Object.keys([...runSpans(said.slice(-1)).values()][0] ?? {})
  const streams = ({ doing, workers = [] }: Job) => !doing && workers.length > 0 && workers.every((id) => shown.includes(id))
  const running = [...commands.map(({ title, startedAt }) => ({ id: undefined, title, startedAt, doing: undefined, teammate: undefined })), ...jobs.filter((job) => !job.waiting && job.id !== bot && !streams(job))]
  const [first] = running
  const run = jobs.find(streams)
  // What a run did is read next, so its reply goes on.
  if (!first && run) return { title: 'Thinking', job: run.id }
  if (!first) return checking && { ...checking, own: true }
  if (running.length === 1) return { title: first.doing ?? first.title, startedAt: first.startedAt, ...first.doing && { own: true, job: first.id }, ...first.teammate && { teammate: first.teammate } }
  return { title: `Working on ${running.length} jobs`, startedAt: first.startedAt }
}

export type SlackDraft = { id: string; text: string; channel: string; root: string; name: string }
export type ActivityRun = { id: string; title: string; coder: Coder; status: string | null; steps: { text: string; done: boolean }[] }
export type HistoryPage = { answer?: string; runs?: ActivityRun[]; draft?: SlackDraft; entries: { id: string; author: string; text: string; at: string }[]; before?: string }

// A task can have a plan before it has a reply. Its activity belongs to the
// task itself, independent of the messages each client chooses to display.
export function taskDetail(thread: Pick<Thread, 'progress' | 'replies'> & { messages: ChatMessage[] }, page?: { runs?: StartedRun[]; answer?: string }) {
  const runs = activityRuns(thread.messages, page?.runs)
  const progress = thread.progress
  const answer = !runs.length && !thread.replies ? page?.answer : undefined
  return { runs, progress, answer }
}

export function historyPath(id: string, before?: string) {
  return '/api/threads/' + encodeURIComponent(id) + '/history' + (before ? '?before=' + encodeURIComponent(before) : '')
}

type Said = { id: string; role: string; metadata?: unknown }
const workOf = (message?: Said) => (message?.metadata ?? {}) as { mainWork?: unknown; taskId?: unknown; answered?: unknown; answers?: unknown; inputIds?: unknown; from?: unknown; late?: unknown }

export function lateTask<T extends { id: string; root?: string | null }>({ said, at, tasks }: { said: Said[]; at: number; tasks?: T[] }): T | undefined {
  const { mainWork, taskId, from, late } = workOf(said[at])
  // What joined a person's own answer needs no name. What joined an answer to a job still does.
  const task = mainWork && (!from || late) ? tasks?.find((each) => each.id === taskId) : undefined
  const above = workOf(said[at - 1])
  if (!task || (above.mainWork && above.taskId === taskId)) return undefined
  const root = said.findIndex((each) => each.id === task.root)
  const mixed = said.slice(root + 1, at).some((each) => each.role === 'user' || (workOf(each).mainWork && workOf(each).taskId !== taskId))
  return root < 0 || mixed ? task : undefined
}

export function answerTo<T extends Said>({ said, task }: { said: T[]; task: { id: string; root?: string | null } }): T | undefined {
  const last = (answers: (work: ReturnType<typeof workOf>) => boolean) => said.filter((each) => each.role === 'assistant' && answers(workOf(each))).at(-1)
  return last(({ taskId }) => taskId === task.id) ?? last(({ answered, answers }) => !!task.root && [answered, answers].flat().includes(task.root))
}

// Who an answer is for, unless the message right above it already shows that.
export function askersOf<T extends Said>({ message, said, senderOf }: { message: T; said: T[]; senderOf: (message: T) => string | undefined }): string[] {
  const askedIn = (reply?: T): string[] => {
    if (reply?.role !== 'assistant') return []
    const { answers, inputIds, answered } = workOf(reply)
    const ids = [answers, inputIds].find((each): each is unknown[] => Array.isArray(each) && each.length > 1) ?? [answered]
    return [...new Set(said.filter((each) => each.role === 'user' && ids.includes(each.id)).flatMap((each) => senderOf(each) ?? []))]
  }
  const askers = askedIn(message)
  const at = said.findIndex((each) => each.id === message.id)
  const before = said.slice(0, at < 0 ? said.length : at)
  const nearest = before.filter((each) => each.role === 'user').at(-1)
  const above = [...nearest ? [senderOf(nearest)] : [], ...askedIn(before.at(-1))]
  return askers.length > 1 || (askers.length && above.some((each) => each !== askers[0])) ? askers : []
}

// A chat can arrive before the live lists. Never render a detached prompt in that gap.
export function tasksByRoot<T extends { root?: string | null }>(snapshot?: T[], open?: T[]) {
  const tasks = new Map<string, T>()
  for (const list of [snapshot, open]) {
    for (const task of list ?? []) if (task.root) tasks.set(task.root, task)
  }
  return tasks
}
