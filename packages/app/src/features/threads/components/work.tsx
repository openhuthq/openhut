import { openedSteps } from '@openhut/common/threads/list.ts'
import { createContext, useContext, useReducer, useRef, useState, type ReactNode } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { elapsed, endSeconds, secondsIn } from '@openhut/common/threads/summary.ts'
import type { ToolCall } from '@openhut/common/threads/thread.ts'
import { Button, Press } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Glyph } from '@/components/glyph'
import { STEP_ICONS } from '@/components/icons'
import { I } from '@/components/ui/icon'
import { botPath } from '@/config/paths'
import { navigate } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'
import { CardFoot, CardHead, ChatCard } from '@/components/chat-card'
import { useBotTools, useConnections, useSetToolPermission } from '@/db/connections'
import { connectionBrand } from '@/config/catalog'
import { kindOf } from '@/features/threads/steps'
import { Seconds } from '@/features/threads/components/live'

// Told each time a person opens or closes something in the chat, so that it stops following the bottom.
export const PauseFollow = createContext<((open: boolean) => void) | undefined>(undefined)
// What the clock said when it stopped.
function useLastSecond(from?: number): number {
  const was = useRef({ from, seconds: 0 })
  if (from !== undefined) was.current.from = from
  else if (was.current.from !== undefined) was.current = { from, seconds: secondsIn(Date.now() - was.current.from) }
  return was.current.seconds
}

// With agents the timer is a disclosure even while the response is in progress.
export function WorkHead({ from, ms, stopped, agents, open, onOpen, children }: { agents?: boolean; from?: number; ms: number; stopped?: boolean; open: boolean; onOpen: (open: boolean) => void; children?: ReactNode }) {
  const seen = useLastSecond(from)
  const label = from === undefined
    ? ms ? `${stopped ? 'Stopped after' : 'Worked for'} ${elapsed(endSeconds({ ms, seen }))}` : 'Worked'
    : <>Working for <Seconds from={from} /></>
  return <div className="flex min-h-8 items-center justify-between gap-2 border-b border-hair pb-1.5 text-sm text-mute tabular-nums">
    <div className="min-w-0 flex-1">{from === undefined || agents ? <Fold open={open} onOpen={onOpen}>{label}</Fold> : <div className="truncate">{label}</div>}</div>
    {children}
  </div>
}

const opened = openedSteps()
export const anyOpen = opened.anyOpen

export function useOpened(id: string): [boolean | undefined, (open: boolean | undefined) => void] {
  const [, draw] = useReducer((times: number) => times + 1, 0)
  return [opened.read(id), (open) => { opened.set(id, open); draw() }]
}

export function Fold({ open, onOpen, children }: { open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  const pause = useContext(PauseFollow)
  return <Press aria-expanded={open} onClick={() => { onOpen(!open); pause?.(!open) }} className="-ml-1 flex min-h-6 max-w-full min-w-0 items-center gap-1 rounded-md px-1 hover:text-ink phone:-my-2.5 phone:min-h-11 pointer-coarse:-my-2.5 pointer-coarse:min-h-11">
    <span className="truncate">{children}</span><Chevron open={open} />
  </Press>
}

export const Chevron = ({ open, className }: { open: boolean; className?: string }) => <span data-moves="" data-open={open || undefined} className={cn('reply-chevron flex shrink-0 text-mute-2', className)}><I icon={ArrowRight01Icon} size={12} /></span>

export function StopButton({ name, disabled, onStop }: { name: string; disabled?: boolean; onStop: () => void }) {
  return <Button variant="secondary" size="icon-tight" round disabled={disabled} aria-label={`Stop ${name}`} title={`Stop ${name}`} className="ml-auto" onClick={onStop}><span className="block size-2 rounded-[1.5px] bg-ink" /></Button>
}

export function RetryButton({ onRetry }: { onRetry: () => unknown }) {
  const [pressed, setPressed] = useState(false)
  const press = () => {
    setPressed(true)
    void Promise.resolve(onRetry()).finally(() => setPressed(false))
  }
  return <Button size="sm" variant="secondary" className="not-italic" disabled={pressed} aria-busy={pressed} onClick={press}>{pressed && <Spinner />}Retry</Button>
}

export function Blocked({ bot, call }: { bot: Bot; call: ToolCall }) {
  const connectionId = call.connectionId
  if (!connectionId) return null
  return <AppBlocked bot={bot} call={call} connectionId={connectionId} />
}

const NOW_SET = { allow: 'Always allow', ask: 'Ask first' }

function AppBlocked({ bot, call, connectionId }: { bot: Bot; call: ToolCall; connectionId: string }) {
  const tools = useBotTools({ agentId: bot.id, connectionId })
  const connection = useConnections().data?.find((each) => each.id === connectionId)
  const set = useSetToolPermission()
  const reads = tools.data?.filter((tool) => tool.group === 'read').map((tool) => tool.name) ?? []
  const allow = () => set.mutate({ agentId: bot.id, connectionId, tools: reads, permission: 'allow' })
  const now = tools.data?.find((tool) => tool.name === call.tool)?.permission
  const icon = connection ? <Glyph name={connectionBrand(connection)} size={18} /> : STEP_ICONS[kindOf(call.tool)]
  if (now) return <ChatCard><CardHead icon={icon} tone="done" title={call.label} status={<>Was set to Never, now {NOW_SET[now]}{set.isSuccess && <span role="status"> · Ask again</span>}</>} /></ChatCard>
  return <ChatCard>
    <CardHead icon={icon} tone="failed" title={call.label} status="Blocked · Set to Never" />
    <CardFoot>
      {call.kind === 'read' && bot.canEdit && <Button size="sm" variant="secondary" disabled={!reads.length || set.isPending} onClick={allow}>Allow reads</Button>}
      <Button size="sm" variant="quiet" onClick={() => navigate(`${botPath({ botId: bot.id, dialog: 'connections', detail: connectionId })}#${encodeURIComponent(call.tool)}`)}>Change permission</Button>
      <Feedback className="basis-full" error={set.error} message="Couldn’t allow reads. Check permissions and try again." />
    </CardFoot>
  </ChatCard>
}
