import { createContext } from 'react'
import { useQueries } from '@tanstack/react-query'
import { StopIcon } from '@hugeicons/core-free-icons'
import { CODER_LOOK, type Bot, type Coder } from '@openhut/common/bots/bot.ts'
import { runLine, type RunSpan, type RunState } from '@openhut/common/threads/activity.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { elapsedShort, tookSeconds } from '@openhut/common/threads/summary.ts'
import { CoderMark } from '@/components/coder-mark'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { threadRoute } from '@/config/paths'
import { usePersonName } from '@/db/people'
import { threadQuery, type ThreadWithMessages } from '@/db/threads'
import { Seconds } from '@/features/threads/components/live'
import { cn } from '@/lib/utils'

export const ActiveAgents = createContext<StartedRun[]>([])
export const ChatRuns = createContext<Map<string, Record<string, RunSpan>>>(new Map())

export type ShownRun = ReturnType<typeof useRuns>[number]

// What Claude Code, Codex and Gemini did: in one reply, or in a whole job.
export function useRuns({ botId, runs, spans, fresh = false }: { botId: string; runs: StartedRun[]; spans?: Record<string, RunSpan>; fresh?: boolean }) {
  const nameOf = usePersonName()
  const threads = useQueries({ queries: runs.map((run) => threadQuery({ botId, threadId: run.id })) })
  return runs.map((run, at) => {
    const { data: thread, isPending, isError } = threads[at]!
    const unavailable = isError && !thread
    return { ...run, thread, unavailable, isPending, ...runLine({ thread, span: spans?.[run.id], nameOf, fresh: fresh && !unavailable }) }
  })
}

const DOTS: Record<RunState, string> = { working: 'bg-unread', needs: 'bg-wait', done: 'bg-pass', failed: 'bg-fail', stopped: 'bg-mute-2' }
export const RUN_TONES: Partial<Record<RunState, string>> = { needs: 'text-wait', failed: 'text-fail' }

const Dot = ({ state }: { state: RunState }) => <i className={cn('absolute -right-px -bottom-px size-2 rounded-full ring-2 ring-canvas', DOTS[state])} />

type Timed = Pick<ShownRun, 'going' | 'startedAt' | 'ms'>

export function RunTime({ going, startedAt, ms }: Timed) {
  if (going) return startedAt ? <Seconds from={startedAt} short /> : null
  return ms > 0 ? elapsedShort(tookSeconds(ms)) : null
}

export function RunLogo({ coder, thread }: { coder: Coder; thread: ThreadWithMessages }) {
  return <span className="relative flex shrink-0"><CoderMark coder={coder} size={16} /><Dot state={runLine({ thread, nameOf: usePersonName() }).state} /></span>
}

export function RunStanding({ thread, stopping, onStop }: { thread: ThreadWithMessages; stopping: boolean; onStop: () => void }) {
  const run = runLine({ thread, nameOf: usePersonName() })
  const time = (run.going && run.startedAt) || run.ms > 0
  return <span className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap text-mute tabular-nums">
    <span role="status" className={run.going ? 'text-unread' : RUN_TONES[run.state]}>{run.word}</span>
    {time && <><span aria-hidden>·</span><RunTime {...run} /></>}
    {run.going && <Button variant="ghost" size="icon" aria-label="Stop" title="Stop" disabled={stopping} className="text-fail" onClick={onStop}><I icon={StopIcon} size={14} /></Button>}
  </span>
}

// A run takes no messages of its own. Its chat says where to write instead: only the bot's own chat has a message box.
export function RunsAlone({ bot, coder }: { bot: Bot; coder: Coder }) {
  return <p className="m-0 shrink-0 border-t border-hair px-4 py-3 text-sm text-mute">{CODER_LOOK[coder].name} runs on its own. To change something, write to <a className="text-ink" href={threadRoute({ botId: bot.id, threadId: bot.id })}>{bot.name}</a>.</p>
}
