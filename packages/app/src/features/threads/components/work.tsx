import { createContext, useContext, useState } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { ToolCall, Work } from '@openhut/common/threads/thread.ts'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Glyph } from '@/components/glyph'
import { STEP_ICONS } from '@/components/icons'
import { I } from '@/components/ui/icon'
import { botPath } from '@/config/paths'
import { navigate } from '@/lib/router'
import { Feedback } from '@/components/feedback'
import { StatusMark, type Mark } from '@/components/status-mark'
import { cn } from '@/lib/utils'
import { CardFoot, CardHead, ChatCard } from '@/components/chat-card'
import { Md } from '@/components/markdown'
import { useBotTools, useConnections, useSetToolPermission } from '@/db/connections'
import { connectionBrand } from '@/config/catalog'
import { durationOf, hintOf, inputShown, kindOf, plainStep, splitLive, toolsOf, workSummary, type StepKind } from '@/features/threads/steps'

export const PauseFollow = createContext<(() => void) | undefined>(undefined)

export function WorkLine({ bot, compact, work: all, notes = [], live, waiting }: { bot: Bot; compact?: boolean; work: Work; notes?: string[]; live: boolean; waiting?: boolean }) {
  const pause = useContext(PauseFollow)
  const onExpand = live ? undefined : pause
  const [open, setOpen] = useState(false)
  const [unfolded, setUnfolded] = useState(false)
  const { finished, running } = splitLive({ work: all, live })
  const [work, now] = waiting ? [finished, undefined] : [all, running]
  if (!work.calls.length) return null
  if (live && !compact) return <LiveSteps bot={bot} calls={work.calls.filter(({ status }) => status !== 'running')} />
  const only = work.calls.length === 1 && !notes.length && !now ? work.calls[0] : undefined
  if (only) return <>
    <ul className="m-0 -ml-1 list-none p-0 pl-1 text-sm text-body"><Row onExpand={onExpand} call={only} ms={work.ms} /></ul>
    {only.status === 'blocked' && <Blocked bot={bot} call={only} />}
  </>
  const { title, count, duration, trouble, label } = workSummary(work, now)
  const summary = compact && work.calls.length > 1 && !live && !open
  const counted = summary || (open && !now && work.calls.length > 1)
  const folded = unfolded || work.calls.length <= 8 ? 0 : work.calls.length - 5
  return <>
    <Collapsible open={open} onOpenChange={(next) => { setOpen(next); if (next) onExpand?.() }} className="@container/work text-sm text-body">
        <CollapsibleTrigger aria-label={label} title={label} className={cn(STEP_LINE, 'group/work', STEP_FOCUS)}>
          {!summary && <Stack live={live} calls={work.calls} max={5} className="hidden @min-[420px]/work:flex" />}
          {!summary && (now ? <Square call={now} className="@min-[420px]/work:hidden" />
            : <Stack live={live} calls={work.calls} max={1} className="@min-[420px]/work:hidden" />)}
          <span className="flex min-w-0 items-center gap-x-2 group-data-panel-open/work:block group-data-panel-open/work:*:mr-1.5 group-data-panel-open/work:*:inline">
            <span key={now?.id} role={now ? 'status' : undefined} className={cn('min-w-0 truncate group-data-panel-open/work:whitespace-normal group-data-panel-open/work:wrap-anywhere', now && 'animate-fade')}>
              <span className={now && 'shimmer'}>{counted ? `${work.calls.length} steps` : title}</span>
            </span>
            {!summary && count && <span className={cn('shrink-0 whitespace-nowrap text-mute tabular-nums')}>· {count}</span>}
            {duration && <span className={cn('shrink-0 whitespace-nowrap text-mute', count && NARROW_META, trouble && '@max-[420px]/work:group-not-data-panel-open/work:hidden')}>· {duration}</span>}
            {trouble && !live && <span className="shrink-0 whitespace-nowrap text-fail">· {trouble}</span>}
          </span>
          <I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute-2 [transition:transform_.15s] group-data-panel-open/work:rotate-90" />
        </CollapsibleTrigger>
      <CollapsibleContent><ul className="mt-1.5 mb-0.5 flex list-none flex-col gap-0.5 rounded-lg border border-hair px-3 py-1.5">
        {notes.map((note, index) => <li key={`note-${index}`} className="py-[3px] text-mute"><Md text={note} compact className="text-sm text-mute" /></li>)}
        {folded > 0 && <li><Button variant="quiet" className="phone:min-h-11 pointer-coarse:min-h-11" onClick={() => { onExpand?.(); setUnfolded(true) }}>{folded} earlier steps</Button></li>}
        {work.calls.slice(folded).map((call) => <Row onExpand={onExpand} key={call.id} call={call} />)}
      </ul></CollapsibleContent>
    </Collapsible>
    {work.calls.filter((call) => call.status === 'blocked').map((call) => <Blocked key={call.id} bot={bot} call={call} />)}
  </>
}

const LIVE_STEPS = 3

function LiveSteps({ bot, calls }: { bot: Bot; calls: ToolCall[] }) {
  const [all, setAll] = useState(false)
  const earlier = all ? 0 : Math.max(0, calls.length - LIVE_STEPS)
  if (!calls.length) return null
  return <>
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-sm text-body">
      {earlier > 0 && <li><Button variant="quiet" className="phone:min-h-11 pointer-coarse:min-h-11" onClick={() => setAll(true)}>{earlier} earlier {earlier === 1 ? 'step' : 'steps'}</Button></li>}
      {calls.slice(earlier).map((call) => <Row key={call.id} call={call} />)}
    </ul>
    {calls.filter((call) => call.status === 'blocked').map((call) => <Blocked key={call.id} bot={bot} call={call} />)}
  </>
}

const NARROW_META = '@max-[300px]/work:group-not-data-panel-open/work:hidden'
const STEP_FOCUS = 'focus-visible:bg-hover'
const STEP_LINE = '-ml-1 flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent py-[3px] pr-2 pl-1 text-left text-inherit hover:bg-tint phone:min-h-11 pointer-coarse:min-h-11'

function Stack({ live, calls, max, className }: { live: boolean; calls: ToolCall[]; max: number; className: string }) {
  return <span aria-hidden className={cn('flex shrink-0 items-center pl-0.5', className)}>
    {toolsOf(calls).slice(-max).map((call) => <Square key={call.connectionId ?? kindOf(call.tool)} call={call} className={cn('-ml-0.5', live && 'animate-pop')} />)}
  </span>
}

const SQUARE = 'relative flex h-[22px] min-w-[22px] shrink-0 items-center justify-center gap-0.5 rounded-[6px] shadow-[0_0_0_2px_var(--canvas)]'

const TONES: Record<StepKind | 'fail', string> = {
  web: 'text-[oklch(66%_.19_250)] bg-canvas',
  find: 'text-[oklch(64%_.19_285)] bg-canvas',
  file: 'text-[oklch(74%_.17_70)] bg-canvas',
  code: 'text-[oklch(68%_.19_150)] bg-canvas',
  memory: 'text-[oklch(67%_.2_350)] bg-canvas',
  task: 'text-[oklch(68%_.14_200)] bg-canvas',
  connection: 'text-[oklch(64%_.2_305)] bg-canvas',
  other: 'text-[oklch(70%_.18_40)] bg-canvas',
  fail: 'text-fail bg-canvas',
}

function Square({ call, className }: { call: ToolCall; className?: string }) {
  const connection = useConnections().data?.find((each) => each.id === call.connectionId)
  const tone = call.status === 'failed' || call.status === 'blocked' ? 'fail' : kindOf(call.tool)
  return <span className={cn(SQUARE, TONES[tone], className)}>
    {connection ? <Glyph name={connectionBrand(connection)} size={13} /> : STEP_ICONS[kindOf(call.tool)]}
  </span>
}

const STATUS: Partial<Record<ToolCall['status'], [string, Mark, string]>> = { failed: ['Failed', 'failed', 'text-fail'], blocked: ['Blocked', 'stopped', 'text-fail'], stopped: ['Stopped', 'stopped', 'text-mute'] }

function Row({ call, ms, onExpand }: { call: ToolCall; ms?: number; onExpand?: () => void }) {
  const status = STATUS[call.status]
  const given = call.input?.trim() === '{}' ? undefined : call.input
  const single = ms !== undefined
  const described = call.tool === 'codemode' || (kindOf(call.tool) === 'code' && call.label === call.past)
  const folded = single || described
  const hint = given && !folded && hintOf(given)
  const input = given && (folded ? given : inputShown(given))
  const label = labelOf(plainStep(call))
  const compact = single && !!(input || call.output)
  const head = <span className={cn('flex min-w-0 gap-2', compact ? 'items-center' : 'items-start')}>
    <Square call={call} />
    <span className={cn('flex min-w-0 items-center gap-x-2 gap-y-0.5 wrap-anywhere', compact ? 'group-data-panel-open/row:flex-wrap' : 'flex-wrap')}>
      <span className={cn('min-w-0', compact && 'truncate group-data-panel-open/row:whitespace-normal', status || call.status === 'running' ? 'text-ink' : 'text-body', call.status === 'running' && 'shimmer')}>{label}</span>
      {hint && !label.includes(hint) && <span className={cn('min-w-0 font-mono text-xs text-mute', compact && 'truncate group-data-panel-open/row:whitespace-normal')}>{hint}</span>}
      {single && ms >= 1000 && <span className="shrink-0 text-mute">· {durationOf(ms)}</span>}
      {status && <span className={cn('inline-flex shrink-0 items-center gap-1', status[2])}><StatusMark mark={status[1]} label="" size={12} />{status[0]}</span>}
    </span>
  </span>
  const error = (call.status === 'failed' || (call.status === 'blocked' && !call.connectionId)) && call.error && <p className="m-0 pt-1 pl-[30px] wrap-anywhere text-body">{call.error}</p>
  if (!input && !call.output) return <li className="animate-fade py-1">{head}{error}</li>
  return <li className="animate-fade py-0.5"><Collapsible onOpenChange={(open) => { if (open) onExpand?.() }}>
    <CollapsibleTrigger title={compact ? label : undefined} className={cn(STEP_FOCUS, 'group/row -ml-1 flex phone:min-h-11 pointer-coarse:min-h-11 w-full min-w-0 cursor-pointer items-center rounded-md border-0 bg-transparent px-1 py-0.5 text-left text-inherit hover:bg-tint')}>{head}<I icon={ArrowRight01Icon} size={11} className="ml-1.5 shrink-0 text-mute group-data-panel-open/row:rotate-90" /></CollapsibleTrigger>
    {error}
    <CollapsibleContent><div className="mt-1.5 mb-1 ml-[30px] flex flex-col gap-1.5">
      {input && <Detail title="Input" text={input} />}
      {call.output && <Detail title="Output" text={call.output} />}
    </div></CollapsibleContent>
  </Collapsible></li>
}

export function StopButton({ name, onStop }: { name: string; onStop: () => void }) {
  return <Button variant="secondary" size="icon-tight" round aria-label={`Stop ${name}`} title={`Stop ${name}`} className="ml-auto" onClick={onStop}><span className="block size-2 rounded-[1.5px] bg-ink" /></Button>
}

export function RetryButton({ onRetry }: { onRetry: () => unknown }) {
  const [pressed, setPressed] = useState(false)
  const press = () => {
    setPressed(true)
    void Promise.resolve(onRetry()).finally(() => setPressed(false))
  }
  return <Button size="sm" variant="secondary" className="not-italic" disabled={pressed} aria-busy={pressed} onClick={press}>{pressed && <Spinner />}Retry</Button>
}

function labelOf(call: ToolCall) {
  if (call.status === 'running') return call.label
  return call.status === 'done' ? call.past : call.label
}

function Detail({ title, text }: { title: string; text: string }) {
  return <div className="flex flex-col gap-1">
    <span className="text-xs text-mute">{title}</span>
    <pre className="m-0 overflow-auto max-h-80 rounded-lg bg-sidebar px-2.5 py-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap text-body">{text}</pre>
  </div>
}

function Blocked({ bot, call }: { bot: Bot; call: ToolCall }) {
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
