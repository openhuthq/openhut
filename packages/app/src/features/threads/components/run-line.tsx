import { createContext, useContext } from 'react'
import { useQueries } from '@tanstack/react-query'
import { CODER_LOOK, type Bot } from '@openhut/common/bots/bot.ts'
import { runLine, shownRuns, type RunSpan, type RunState } from '@openhut/common/threads/activity.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { elapsed } from '@openhut/common/threads/summary.ts'
import { CoderMark } from '@/components/coder-mark'
import { StatusMark, type Mark } from '@/components/status-mark'
import { Press } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { usePersonName } from '@/db/people'
import { threadQuery } from '@/db/threads'
import { Seconds } from '@/features/threads/components/live'
import { ChatFiles, Message, Unfolded, uiMessageOf, type BotMessage } from '@/features/threads/components/messages'
import { PauseFollow, useOpened } from '@/features/threads/components/work'
import { shownTitle } from '@/features/threads/thread-row'
import { cn } from '@/lib/utils'

export const ChatRuns = createContext<Map<string, Record<string, RunSpan>>>(new Map())

const NONE: StartedRun[] = []
const runsIn = (message: BotMessage): StartedRun[] => message.parts.flatMap((part) => part.type === 'data-runs' ? part.data : NONE)

export type ShownRun = ReturnType<typeof useRuns>[number]

// What Claude Code, Codex and Gemini did for this reply. A run named twice in it shows once.
export function useRuns({ botId, message, fresh }: { botId: string; message: BotMessage; fresh: boolean }) {
  const nameOf = usePersonName()
  const spans = useContext(ChatRuns).get(message.id)
  const runs = [...new Map(runsIn(message).map((run) => [run.id, run])).values()]
  const threads = useQueries({ queries: runs.map((run) => threadQuery({ botId, threadId: run.id })) })
  return runs.map((run, at) => {
    const thread = threads[at]!.data
    return { ...run, thread, ...runLine({ thread, span: spans?.[run.id], nameOf, fresh }) }
  })
}

const MARKS: Record<RunState, Mark> = { working: 'working', needs: 'needs', done: 'done', failed: 'failed', stopped: 'stopped' }

const LIMIT = 3

export function RunLines({ runs, folded, ...row }: { bot: Bot; runs: ShownRun[]; folded: boolean; alone: boolean }) {
  const [all = false, setAll] = useOpened(`runs.${runs[0]?.id}`)
  const shown = shownRuns({ runs, folded, limit: all ? Infinity : LIMIT })
  const more = runs.length - shown.length
  return <>
    {shown.map((run) => <RunLine key={run.id} run={run} {...row} />)}
    {!folded && more > 0 && <Press onClick={() => setAll(true)} className="flex min-h-7 items-center self-start pl-8 text-sm text-mute hover:text-ink pointer-coarse:min-h-11">Show {more} more</Press>}
  </>
}

// One row per run: its logo, its title, its latest words, for how long and how it stands. What it said and did opens under it, and one
// that works alone opens by itself.
function RunLine({ bot, run, alone }: { bot: Bot; run: ShownRun; alone: boolean }) {
  const { id, coder, title, thread, replies, going, ms, startedAt, state, detail } = run
  const [open = going && alone, setOpen] = useOpened(`run.${id}.${replies[0]?.id ?? ''}`)
  const pause = useContext(PauseFollow)
  // Steps opened in a run keep it open.
  const onOpened = (opens: boolean) => { if (opens) setOpen(true); pause?.(opens) }
  const clock = startedAt ? <Seconds from={startedAt} /> : 'Starting'
  const spent = ms > 0 && elapsed(Math.max(1, Math.round(ms / 1000)))
  return <div className="flex min-w-0 flex-col gap-2 text-sm text-mute">
    <Press aria-expanded={open} aria-label={`${CODER_LOOK[coder].name}: ${shownTitle(thread?.title || title)}`} onClick={() => { setOpen(!open); pause?.(!open) }} className="-mx-1 flex min-h-7 min-w-0 items-center gap-2.5 rounded-lg px-1 text-left hover:bg-tint phone:-my-2 phone:min-h-11 pointer-coarse:-my-2 pointer-coarse:min-h-11">
      <span className="grid size-[22px] shrink-0 place-items-center"><CoderMark coder={coder} size={16} /></span>
      <span className="max-w-[70%] shrink-0 truncate font-medium text-ink">{shownTitle(thread?.title || title)}</span>
      <span className={cn('min-w-0 flex-1 truncate', state === 'failed' && 'text-fail', state === 'needs' && 'text-wait')}>{(!open || state === 'needs' || state === 'failed') && detail}</span>
      <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">{going ? clock : spent}{going ? <Spinner className="size-3.5" /> : <StatusMark mark={MARKS[state]} size={14} />}</span>
    </Press>
    {thread && open && replies.length > 0 && <ChatFiles value={{ agentId: thread.agentId, threadId: id }}><Unfolded value><PauseFollow value={onOpened}>
      <div className="flex min-w-0 flex-col gap-2 pl-8">{replies.map((each) => <Message key={each.id} bot={bot} thread={thread} message={uiMessageOf(each)} live={false} seen={false} />)}</div>
    </PauseFollow></Unfolded></ChatFiles>}
  </div>
}
