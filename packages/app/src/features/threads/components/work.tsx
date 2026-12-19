import { keepComposerDown } from '@/lib/layout'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { ToolCall, Work } from '@openhut/common/threads/thread.ts'
import { Button } from '@/components/ui/button'
import { Orb } from '@/components/orb'
import { ActivityTime } from '@/features/threads/components/live'
import { Spinner } from '@/components/ui/spinner'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Glyph } from '@/components/glyph'
import { STEP_ICONS } from '@/components/icons'
import { HIT_44, I, PILL } from '@/components/kit'
import { agentPath } from '@/config/paths'
import { navigate } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { StatusMark } from '@/components/status-mark'
import { cn } from '@/lib/utils'
import { CARD_SHELL } from '@/components/chat-card'
import { Md } from '@/components/markdown'
import { useAgentTools, useConnections, useSetToolPermission } from '@/lib/queries/connections'
import { connectionBrand } from '@/config/catalog'
import { durationOf, hintOf, inputShown, kindOf, orbOf, splitLive, stackOf, workSummary, type StepKind } from '@/features/threads/steps'

export const PauseFollow = createContext<(() => void) | undefined>(undefined)

export function WorkLine({ agent, work, notes = [], live, answered, onRetry, activity }: { agent: Agent; work: Work; activity?: { from: number; stop: ReactNode }; notes?: string[]; live: boolean; answered: boolean; onRetry?: () => unknown }) {
  const pause = useContext(PauseFollow)
  const onExpand = live ? undefined : pause
  const [expanded, setExpanded] = useState<boolean>()
  const [unfolded, setUnfolded] = useState(false)
  const { running: now } = splitLive({ work, live })
  if (!work.calls.length) return null
  const error = work.error !== undefined && answered && <li className="flex flex-wrap items-center gap-2 py-1 wrap-anywhere text-body"><StatusMark mark="failed" size={12} />{work.error}{onRetry && <RetryButton onRetry={onRetry} />}</li>
  const only = work.calls.length === 1 && !notes.length && !now ? work.calls[0] : undefined
  if (only) return <>
    <ul className="m-0 -ml-1 list-none p-0 pl-1 text-sm text-body"><Row onExpand={onExpand} call={only} ms={work.ms} />{error}</ul>
    {only.status === 'blocked' && <Blocked agent={agent} call={only} />}
  </>
  const { title, count, duration, trouble, label } = workSummary(work, now)
  const open = expanded ?? (work.error !== undefined)
  const elapsed = activity && (!open || !duration)
  const compactCount = activity?.stop ? '@max-[360px]/work:sr-only' : '@max-[300px]/work:sr-only'
  const folded = unfolded || work.calls.length <= 8 ? 0 : work.calls.length - 5
  return <>
    <Collapsible open={open} onOpenChange={(next) => { setExpanded(next); if (next) onExpand?.() }} className="@container/work text-sm text-body">
      <div className="flex min-w-0 items-center gap-2">
        {activity && <span className="sr-only" role="status">{agent.name} is working · {title}</span>}
        <CollapsibleTrigger aria-label={elapsed ? undefined : label} title={label} className={cn(STEP_LINE, 'group/work', STEP_FOCUS)}>
          {activity && now && <Orb state={orbOf(now.tool)} size={20} />}
          <Stack live={live} calls={work.calls} max={5} className="hidden @min-[420px]/work:flex" />
          {!activity && (now ? <Square call={now} className="@min-[420px]/work:hidden" />
            : <Stack live={live} calls={work.calls} max={1} className="@min-[420px]/work:hidden" />)}
          <span className="flex min-w-0 items-center gap-x-2 gap-y-0.5 group-data-panel-open/work:flex-wrap">
            <span key={now?.id} role={now && !activity ? 'status' : undefined} className={cn('min-w-0 truncate group-data-panel-open/work:whitespace-normal group-data-panel-open/work:wrap-anywhere', now && 'motion-safe:animate-[roll_.35s_cubic-bezier(.2,.8,.2,1)]')}>
              <span className={now && 'shimmer'}>{title}</span>
            </span>
            {count && <span className={cn('shrink-0 whitespace-nowrap text-mute-2 tabular-nums', trouble ? COMPACT_META : elapsed && !open && compactCount)}>· {count}</span>}
            {elapsed ? <ActivityTime from={activity.from} className={trouble ? COMPACT_META : undefined} />
              : duration && <span className={cn('shrink-0 whitespace-nowrap text-mute-2', trouble ? COMPACT_META : count && NARROW_META)}>· {duration}</span>}
            {trouble && <span className="max-w-[65%] shrink-0 truncate text-fail group-data-panel-open/work:max-w-full group-data-panel-open/work:whitespace-normal">· {trouble}</span>}
          </span>
          <I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute-2 [transition:transform_.15s] group-data-panel-open/work:rotate-90" />
        </CollapsibleTrigger>
        {activity?.stop}
      </div>
      <CollapsibleContent><ul className="mt-1 mr-0 mb-0.5 ml-[9px] flex list-none flex-col gap-0.5 border-l-[1.5px] border-hair py-0.5 pr-0 pl-3">
        {notes.map((note, index) => <li key={`note-${index}`} className="py-[3px] text-mute"><Md text={note} compact className="text-sm text-mute" /></li>)}
        {folded > 0 && <li><Button type="button" variant="bare" className="-ml-1 rounded-md px-1 py-1 text-mute hover:bg-tint phone:min-h-11 pointer-coarse:min-h-11" onClick={() => { onExpand?.(); setUnfolded(true) }}>{folded} earlier steps</Button></li>}
        {work.calls.slice(folded).map((call) => <Row onExpand={onExpand} key={call.id} call={call} />)}
        {error}
      </ul></CollapsibleContent>
    </Collapsible>
    {work.calls.filter((call) => call.status === 'blocked').map((call) => <Blocked key={call.id} agent={agent} call={call} />)}
  </>
}

const NARROW_META = '@max-[300px]/work:group-not-data-panel-open/work:hidden'
const COMPACT_META = '@max-[540px]/work:group-not-data-panel-open/work:hidden'
const STEP_FOCUS = 'focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1'
const STEP_LINE = '-ml-1 flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent py-[3px] pr-2 pl-1 text-left text-inherit hover:bg-tint phone:min-h-11 pointer-coarse:min-h-11'

export function StepLink({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  return <a href={href} className={cn(STEP_LINE, 'text-sm text-body no-underline')}>
    <span className={cn(SQUARE, 'bg-canvas')}>{icon}</span>
    {children}
    <I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute-2" />
  </a>
}

function Stack({ live, calls, max, className }: { live: boolean; calls: ToolCall[]; max: number; className: string }) {
  const { hidden, squares } = stackOf(calls, max)
  return <span aria-hidden className={cn('flex shrink-0 items-center pl-1.5', className)}>
    {hidden > 0 && <span className={cn(SQUARE, '-ml-1.5 w-7 pr-1.5 text-[10px] font-semibold text-mute bg-[color-mix(in_oklab,var(--ink)_8%,var(--canvas))]')}>+{hidden}</span>}
    {squares.map((square) => <Square key={square.key} call={square.call} count={square.count} className={cn('-ml-1.5', live && 'motion-safe:animate-[pop_.4s_cubic-bezier(.34,1.56,.64,1)]', square.count > 1 && 'mr-1.5')} />)}
  </span>
}

export type Thought = { text: string; state?: 'streaming' | 'done'; ms?: number }

export function Thoughts({ thoughts, live }: { thoughts: Thought[]; live: boolean }) {
  if (!thoughts.some((each) => each.text.trim())) return null
  if (live && thoughts.at(-1)?.state === 'streaming') return <span className="shimmer w-fit text-sm" role="status">Thinking</span>
  const ms = thoughts.reduce((sum, each) => sum + (each.ms ?? 0), 0)
  return <span className="text-sm text-mute">{ms >= 1000 ? `Thought for ${durationOf(ms)}` : 'Thought'}</span>
}

const SQUARE = 'relative flex h-[22px] min-w-[22px] shrink-0 items-center justify-center gap-0.5 rounded-[6px] shadow-[0_0_0_2px_var(--canvas)]'

const TONES: Record<StepKind | 'fail', string> = {
  web: 'text-[oklch(66%_.19_250)] bg-canvas',
  find: 'text-[oklch(64%_.19_285)] bg-canvas',
  file: 'text-[oklch(74%_.17_70)] bg-canvas',
  code: 'text-[oklch(68%_.19_150)] bg-canvas',
  memory: 'text-[oklch(67%_.2_350)] bg-canvas',
  task: 'text-[oklch(68%_.14_200)] bg-canvas',
  app: 'text-[oklch(64%_.2_305)] bg-canvas',
  other: 'text-[oklch(70%_.18_40)] bg-canvas',
  fail: 'text-fail bg-canvas',
}

function Square({ call, count = 1, className }: { call: ToolCall; count?: number; className?: string }) {
  const connection = useConnections().data?.find((each) => each.id === call.connectionId)
  const tone = call.status === 'failed' || call.status === 'blocked' ? 'fail' : kindOf(call.tool)
  return <span className={cn(SQUARE, TONES[tone], count > 1 && 'px-1.5', className)}>
    {connection ? <Glyph name={connectionBrand(connection)} size={13} /> : STEP_ICONS[kindOf(call.tool)]}
    {count > 1 && <b className="text-[11px] font-semibold tabular-nums">{count}</b>}
  </span>
}

const STATUS = { failed: ['Failed', 'failed'], blocked: ['Blocked', 'stopped'] } as const

function Row({ call, ms, onExpand }: { call: ToolCall; ms?: number; onExpand?: () => void }) {
  const status = call.status === 'failed' || call.status === 'blocked' ? STATUS[call.status] : undefined
  const hint = call.input && hintOf(call.input)
  const input = call.input && inputShown(call.input)
  const label = labelOf(call)
  const compact = ms !== undefined && !!(input || call.output)
  const head = <span className={cn('flex min-w-0 gap-2', compact ? 'items-center' : 'items-start')}>
    <Square call={call} />
    <span className={cn('flex min-w-0 items-center gap-x-2 gap-y-0.5 wrap-anywhere', compact ? 'group-data-panel-open/row:flex-wrap' : 'flex-wrap')}>
      <span className={cn('min-w-0', compact && 'truncate group-data-panel-open/row:whitespace-normal', status || call.status === 'running' ? 'text-ink' : 'text-body', call.status === 'running' && 'shimmer')}>{label}</span>
      {hint && !label.includes(hint) && <span className={cn('min-w-0 font-mono text-xs text-mute-2', compact && 'truncate group-data-panel-open/row:whitespace-normal')}>{hint}</span>}
      {ms !== undefined && ms > 10_000 && <span className="shrink-0 text-mute-2">· {durationOf(ms)}</span>}
      {status && <span className="inline-flex shrink-0 items-center gap-1 text-fail"><StatusMark mark={status[1]} label="" size={12} />{status[0]}</span>}
    </span>
  </span>
  const error = (call.status === 'failed' || (call.status === 'blocked' && !call.connectionId)) && call.error && <p className="m-0 pt-1 pl-[30px] wrap-anywhere text-body">{call.error}</p>
  if (!input && !call.output) return <li className="py-1">{head}{error}</li>
  return <li className="py-0.5"><Collapsible onOpenChange={(open) => { if (open) onExpand?.() }}>
    <CollapsibleTrigger title={compact ? label : undefined} className={cn(STEP_FOCUS, 'group/row -ml-1 flex phone:min-h-11 pointer-coarse:min-h-11 w-full min-w-0 cursor-pointer items-center rounded-md border-0 bg-transparent px-1 py-0.5 text-left text-inherit hover:bg-tint')}>{head}<I icon={ArrowRight01Icon} size={11} className="ml-1.5 shrink-0 text-mute group-data-panel-open/row:rotate-90" /></CollapsibleTrigger>
    {error}
    <CollapsibleContent><div className="mt-1.5 mb-1 ml-[30px] flex flex-col gap-1.5">
      {input && <Detail title="Input" text={input} />}
      {call.output && <Detail title="Output" text={call.output} />}
    </div></CollapsibleContent>
  </Collapsible></li>
}

export function StopButton({ name, onStop }: { name: string; onStop: () => void }) {
  return <Button type="button" variant="bare" aria-label={`Stop ${name}`} title={`Stop ${name}`} className={cn(HIT_44, STEP_FOCUS, 'ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-soft not-disabled:hover:bg-mid')} onClick={() => { keepComposerDown(); onStop() }}><span className="block size-2 rounded-[1.5px] bg-ink" /></Button>
}

export function RetryButton({ onRetry }: { onRetry: () => unknown }) {
  const [pressed, setPressed] = useState(false)
  const press = () => {
    setPressed(true)
    void Promise.resolve(onRetry()).finally(() => setPressed(false))
  }
  return <Button type="button" variant="secondary" className={cn(PILL, 'gap-1.5 not-italic')} disabled={pressed} aria-busy={pressed} onClick={press}>{pressed && <Spinner />}Retry</Button>
}

function labelOf(call: ToolCall) {
  if (call.status === 'running') return call.label
  return call.status === 'done' ? call.past : call.label
}

function Detail({ title, text }: { title: string; text: string }) {
  const lines = text.split('\n')
  return <div className="flex flex-col gap-1">
    <span className="text-xs text-mute-2">{title}</span>
    <pre className="m-0 overflow-hidden rounded-lg bg-sidebar px-2.5 py-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap text-body">{lines.slice(0, 5).join('\n')}{lines.length > 5 && <span className="block text-mute-2">+{lines.length - 5} more lines</span>}</pre>
  </div>
}

function Blocked({ agent, call }: { agent: Agent; call: ToolCall }) {
  const connectionId = call.connectionId
  if (!connectionId) return null
  return <div className={cn(CARD_SHELL, 'flex-row flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5')}>
    <Square call={call} />
    <AppBlocked agent={agent} call={call} connectionId={connectionId} />
  </div>
}

const NOW_SET = { allow: 'Always allow', ask: 'Ask first' }

function AppBlocked({ agent, call, connectionId }: { agent: Agent; call: ToolCall; connectionId: string }) {
  const tools = useAgentTools({ agentId: agent.id, connectionId })
  const set = useSetToolPermission()
  const reads = tools.data?.filter((tool) => tool.group === 'read').map((tool) => tool.name) ?? []
  const allow = () => set.mutate({ agentId: agent.id, connectionId, tools: reads, permission: 'allow' })
  const now = tools.data?.find((tool) => tool.name === call.tool)?.permission
  if (now) return <span className="min-w-0 flex-1 text-[13px] text-mute">{call.label} was set to Never. It’s {NOW_SET[now]} now. {set.isSuccess && <span role="status">Ask again.</span>}</span>
  return <>
    <span className="min-w-0 flex-1 text-[13px] text-ink">{call.label} is set to Never</span>
    <span className="flex shrink-0 gap-1.5">
      {call.kind === 'read' && agent.canEdit && <Button type="button" variant="secondary" className={PILL} disabled={!reads.length || set.isPending} onClick={allow}>Allow reads</Button>}
      <Button type="button" variant="ghost" className={PILL} onClick={() => navigate(`${agentPath({ agentId: agent.id, dialog: 'apps', detail: connectionId })}#${encodeURIComponent(call.tool)}`)}>Change permission</Button>
    </span>
    <Feedback className="basis-full" error={set.error} message="Couldn’t allow reads. Check permissions and try again." />
  </>
}
