import { CODER_LOOK, isCoder, type Coder } from '../bots/coder.ts'
import type { LiveBotBoard } from '../live.ts'
import type { StartedRun } from './delegation.ts'
import { sentAt } from './days.ts'
import { workLine } from './destination.ts'
import { plainLine, sinceOf } from './reply.ts'
import { elapsed, labelOf, liveCall, tookSeconds } from './summary.ts'
import type { ChatMessage, StepUse, Thread, ToolCall } from './thread.ts'

// A run can be referenced again on every follow-up. Keep one timeline per execution.
export function activityRuns(messages: { role: string; parts: { type: string; data?: unknown }[] }[], saved: StartedRun[] = []) {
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
type Stretch = { startedAt?: number; ms: number }

export const workIn = (reply?: ChatMessage) => reply?.parts.find(({ type }) => type === 'data-work')?.data as { ms?: number; error?: string; calls?: ToolCall[] } | undefined
// A reply that took no step has its time on itself.
export const workedFor = (reply: ChatMessage): number => workIn(reply)?.ms ?? (reply.metadata as { ms?: number } | undefined)?.ms ?? 0
export const isWorking = ({ metadata }: ChatMessage) => (metadata as { working?: unknown } | undefined)?.working === true

const PAUSE_MS = 60_000

// How long the work took, and when a clock on it started. What ran at the same time counts once. A long pause, like the wait for an
// approval, isn't work, so a clock leaves it out and stops on the number that stays.
export function workedOn(all: Stretch[]): { ms: number; startedAt?: number } {
  const saved = all.flatMap(({ startedAt, ms }) => startedAt && Number.isFinite(startedAt) ? [{ startedAt, ms }] : []).sort((a, b) => a.startedAt - b.startedAt)
  const unsaved = all.filter(({ startedAt }) => !Number.isFinite(startedAt)).reduce((sum, { ms }) => sum + ms, 0)
  let until = 0
  const ms = saved.reduce((sum, { startedAt, ms }) => {
    const from = until && startedAt - until <= PAUSE_MS ? until : startedAt
    until = Math.max(until, startedAt + ms)
    return sum + Math.max(0, until - from)
  }, unsaved)
  return { ms, ...saved.length && { startedAt: until - ms } }
}

// A run stands where it does since it was last asked, and what was asked while it still writes comes after this. `stretches` are all it did
// in the span, for the clock of the reply.
function runWork<M extends ChatMessage>({ thread, span: { from = '', until } = {} }: { thread: RunThread<M> | undefined; span?: RunSpan }) {
  const said = thread?.messages.filter(({ id, metadata }) => !(metadata as { notice?: unknown } | undefined)?.notice && id >= from && (!until || id < until)) ?? []
  const all = said.filter(({ role }) => role === 'assistant')
  const writing = all.filter(isWorking).at(-1)
  const asked = said.filter(({ id, role }) => role === 'user' && (!writing || id < writing.id)).at(-1)?.id ?? ''
  const replies = all.filter(({ id }) => id > asked)
  const last = replies.at(-1)
  const going = !!thread?.activeWork && (last ? isWorking(last) : !until || thread.messages.some((each) => isWorking(each) && each.id < from))
  const stretches = all.map((reply): Stretch => {
    const startedAt = sentAt(reply.id)
    return { startedAt, ms: going && reply === last && Number.isFinite(startedAt) ? Date.now() - startedAt : workedFor(reply) }
  })
  return { all, replies, going, stretches, ...workedOn(stretches.slice(all.length - replies.length)) }
}

export type RunState = 'working' | 'needs' | 'done' | 'failed' | 'stopped'
const RUN_WORD: Record<RunState, string> = { working: 'Running', needs: 'Waiting', done: 'Done', failed: 'Failed', stopped: 'Stopped' }
type Held = Parameters<typeof workLine>[0]

// How a run reads, as in T3 Code: how it stands, for how long, and what it does now (its step, else its latest words). One that has
// just started (`fresh`) works before anything about it is here. Only the last reply that names a run says that it waits. An older one says how its own part ended.
export function runLine<M extends ChatMessage>({ thread, span, nameOf, fresh = false }: { fresh?: boolean; thread: RunThread<M> & Held['thread'] | undefined; span?: RunSpan } & Pick<Held, 'nameOf'>): ReturnType<typeof runWork<M>> & { state: RunState; word: string; detail: string } {
  const known = runWork({ thread, span })
  const work = { ...known, going: thread ? known.going : fresh }
  const words = work.replies.flatMap(({ parts }) => parts.flatMap(({ type, text }) => type === 'text' && typeof text === 'string' && text.trim() ? [text] : []))
  const said = plainLine(words.at(-1) ?? '')
  const reads = ({ state, word = RUN_WORD[state], detail }: { state: RunState; word?: string; detail?: string }) => ({ ...work, state, word, detail: detail ?? said })
  if (work.going && !work.replies.length) return reads({ state: 'working', word: thread?.messages.some(isWorking) ? 'Queued' : 'Starting' })
  const { calls = [], error } = workIn(work.replies.at(-1)) ?? {}
  if (work.going) {
    const step = liveCall(calls)
    const between = calls.length ? 'Thinking' : said
    return reads({ state: 'working', detail: step ? labelOf(step) : between })
  }
  if (span?.until && error) return error === 'Stopped.' ? reads({ state: 'stopped' }) : reads({ state: 'failed', detail: error })
  const line = thread && !span?.until ? workLine({ thread, nameOf }) : undefined
  if (line?.state === 'needs') return reads({ state: 'needs', word: line.text, detail: line.reason && line.reason.charAt(0).toUpperCase() + line.reason.slice(1) })
  if (line?.state !== 'stopped') return reads({ state: 'done' })
  if (thread?.status === 'stopped' || line.text === 'Stopped') return reads({ state: 'stopped' })
  return reads({ state: 'failed', detail: line.reason })
}

// A queued follow-up shares a chat with the agent still finishing the previous request.
export function agentRow(run: { state: RunState; word: string; detail: string; unavailable: boolean }, loading: boolean) {
  const unknown = run.unavailable || loading && run.state !== 'working'
  const label = run.unavailable ? 'Status unavailable' : unknown ? 'Loading'
    : run.state === 'working' ? 'Working' : run.state === 'done' ? 'Completed' : run.word
  const detail = run.word === 'Queued' ? 'Finishing earlier work' : run.detail
  const explain = run.word === 'Queued' || needsLook(run)
  return { label, detail, explain, tone: unknown ? 'stopped' as const : run.state }
}

// What a screen reader says for the line that opens a run. A clock that still runs isn't read.
export const runLabel = ({ name, coder, word, detail, going, ms }: { name: string; coder: Coder; word: string; detail: string; going: boolean; ms: number }): string =>
  [`Open ${name}`, `${CODER_LOOK[coder].name}, ${word}${going || !ms ? '' : `, ${elapsed(tookSeconds(ms))}`}`, detail].filter(Boolean).join('. ')

// A folded reply still shows that a run failed or waits for someone.
export const needsLook = ({ state }: { state: RunState }): boolean => state === 'failed' || state === 'needs'

// A person who stops one of two runs hasn't stopped the reply: what ended last says it, a run or the bot itself.
export function endedStopped({ runs, turns }: { runs: (Stretch & { state: RunState })[]; turns: Stretch[] }): boolean {
  const ended = [...turns.map((turn) => ({ ...turn, state: 'done' })), ...runs].sort((a, b) => (a.startedAt ?? 0) + a.ms - (b.startedAt ?? 0) - b.ms)
  return ended.at(-1)?.state === 'stopped'
}

// The bot still reads what its runs did, unless a person stopped them all.
export const stillReads = ({ doing, runs, stopped }: { doing?: string; runs: { state: RunState }[]; stopped?: boolean }): boolean => !!doing && !stopped && (!runs.length || runs.some(({ state }) => state !== 'stopped'))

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
  const doing = new Map<string, Own>()
  let checking: Checking | undefined
  for (const t of board?.threads ?? []) {
    if (t.agent.state === 'idle') continue
    const id = t.taskId ?? t.id.split('.')[0]!
    // The bot itself is on the job, like when it checks what Claude Code did and answers.
    const since = t.agent.startedAt ?? t.startedAt
    const own = t.id.startsWith(`${bot}.`) ? { title: t.agent.step || (t.agent.state === 'replying' ? 'Writing' : 'Thinking'), ...t.agent.step && t.agent.use && { use: t.agent.use }, ...since && { startedAt: since }, ...t.agent.work && { work: t.agent.work } } : undefined
    if (id === bot) {
      if (own) checking = { ...own, ...t.agent.work && { job: t.agent.work } }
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
      root: id === bot ? null : task?.root ?? null, askedBy: (id === bot ? undefined : task?.startedBy) ?? asking.get(id) ?? null, ...began.has(id) && { startedAt: began.get(id) }, ...doing.has(id) && { doing: doing.get(id)!.title, own: doing.get(id) }, ...worker && worker !== bot && { teammate: worker },
    }
  }).sort((a, b) => Number(b.waiting) - Number(a.waiting) || (a.root ?? '').localeCompare(b.root ?? ''))
  const working = active.size > 1 ? `Working on ${active.size} tasks` : active.size ? 'Working' : undefined
  return { label: working ?? (idle.length ? 'Waiting for you' : undefined), count: items.length, items, checking, startedAt: starts.sort()[0] }
}

// What a line of the list opens: the one run that does the work, else the job.
export const opensTo = ({ id, workers }: { id: string; workers: string[] }): string => workers.length === 1 ? workers[0]!.split('.')[0]! : id

// What the bot itself does on a job, and since when.
type Own = { title: string; use?: StepUse; startedAt?: string; work?: string }
// In the chat itself it has no job of its own, only the work it goes on with.
type Checking = Own & { job?: string }
type Job = { id: string; title: string; doing?: string; own?: Own; root: string | null; waiting: boolean; workers?: string[]; startedAt?: string; teammate?: string }

// A chat has one live line, there for as long as anything works. While no reply is being written, it is this one, for everything
// that runs in the background. A Claude Code, Codex or Gemini run that ends the chat shows in its reply (`job`), and then it is the one line. The header lists each of several.
export function liveBelow({ commands = [], jobs, checking, bot, said }: { commands?: { title: string; startedAt?: string }[]; jobs: Job[]; checking?: Checking; bot: string; said: (Said & { parts: { type: string; data?: unknown }[] })[] }): Own & { teammate?: string; own?: boolean; job?: string; coder?: Coder } | undefined {
  const shown = Object.keys([...runSpans(said.slice(-1)).values()][0] ?? {})
  const streams = ({ doing, workers = [] }: Job) => !doing && workers.length > 0 && workers.every((id) => shown.includes(id))
  const run = jobs.find(streams)
  const own = ownWork({ jobs, checking: run ? undefined : checking, bot, last: said.at(-1) })
  if (own) return own
  // What a run did is read next, so its reply goes on.
  if (run) return { title: 'Thinking', job: run.id }
  const behind = commands.map(({ title, startedAt }) => ({ id: undefined, title, startedAt, teammate: undefined, workers: undefined }))
  const running = [...behind, ...jobs.filter((job) => !job.waiting && job.id !== bot && (!job.doing || !!job.workers?.length))]
  const [first] = running
  if (!first) return undefined
  // Runs that an earlier reply shows go by the logo of the first one here.
  const worker = activityRuns(said).find(({ id }) => first.workers?.includes(id))
  if (running.length === 1) return { title: first.title, startedAt: first.startedAt, ...first.teammate && { teammate: first.teammate }, ...worker && { coder: worker.coder } }
  return { title: `Working on ${running.length} jobs`, startedAt: first.startedAt }
}

// What the bot reads is what it does now, so it comes before what runs meanwhile. Once its answer is in the chat, the board can still name it for a moment.
function ownWork({ jobs, checking, bot, last }: { jobs: Job[]; checking?: Checking; bot: string; last?: Said }): Checking & { own: true } | undefined {
  const job = jobs.find(({ id, waiting, doing }) => doing && !waiting && id !== bot)
  const own = job ? { title: job.doing!, ...job.own, job: job.id } : checking
  const { mainWork, agentId = bot } = workOf(last)
  // A teammate's answer, or one to another job, can land here meanwhile.
  const its = own?.work ? mainWork === own.work : agentId === bot
  const answered = last?.role === 'assistant' && !!mainWork && its && sentAt(last.id) >= Date.parse(own?.startedAt ?? '')
  return own && !answered ? { ...own, own: true } : undefined
}

// Under an answer it is the next reply. The words it writes show there a moment later, so nothing says that it writes.
export const nextDoing = (title: string): string => title === 'Writing' ? 'Thinking' : title

// Where that line goes: into the last reply while that one goes on, under it once it has answered, and nowhere while the reply's own runs show the same.
export function placeBelow({ below, last }: { below?: { own?: boolean; job?: string }; last?: { jobs?: unknown[]; answered?: boolean } }): 'reply' | 'under' | undefined {
  if (!below) return undefined
  if (!below.job || !last?.jobs?.includes(below.job)) return 'under'
  if (!last.answered) return 'reply'
  return below.own ? 'under' : undefined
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
const workOf = (message?: Said) => (message?.metadata ?? {}) as { mainWork?: unknown; agentId?: unknown; taskId?: unknown; answered?: unknown; answers?: unknown; inputIds?: unknown; from?: unknown; late?: unknown }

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
