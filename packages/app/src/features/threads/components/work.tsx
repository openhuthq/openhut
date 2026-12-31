import { createContext, useContext, useReducer, useState, type ReactNode } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Steps } from '@openhut/common/threads/reply.ts'
import { elapsed } from '@openhut/common/threads/summary.ts'
import type { Coder } from '@openhut/common/bots/bot.ts'
import { CoderMark } from '@/components/coder-mark'
import type { ToolCall } from '@openhut/common/threads/thread.ts'
import { Button, Press } from '@/components/ui/button'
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
import { didLine, headingOf, hintOf, inputShown, kindOf, labelOf, liveCall, toolsOf, triedOnly, troubleLine, type StepKind } from '@/features/threads/steps'
import { Seconds } from '@/features/threads/components/live'

// Told each time a person opens or closes something in the chat, so that it stops following the bottom.
export const PauseFollow = createContext<((open: boolean) => void) | undefined>(undefined)

// A clock that ticks from Send until the reply is done. Then it is the fold with everything the bot did.
export function WorkHead({ from, ms, stopped, trouble, coders, open, onOpen, children }: { coders: Coder[]; from?: number; ms: number; stopped?: boolean; trouble?: string; open: boolean; onOpen: (open: boolean) => void; children?: ReactNode }) {
  const marks = coders.length > 0 && <span className="ml-1.5 inline-flex gap-1 align-[-2px]">{coders.map((coder) => <CoderMark key={coder} coder={coder} size={14} />)}</span>
  return <div className="flex min-h-8 items-center justify-between gap-2 border-b border-hair pb-1.5 text-sm text-mute tabular-nums">
    {from === undefined
      ? <Fold open={open} onOpen={onOpen}>{ms ? `${stopped ? 'Stopped after' : 'Worked for'} ${elapsed(Math.max(1, Math.round(ms / 1000)))}` : 'Worked'}{marks}{!open && trouble && <span className="text-fail"> · {trouble}</span>}</Fold>
      : <span>Working for <Seconds from={from} />{marks}</span>}
    {children}
  </div>
}

const opened = new Map<string, boolean>()

// What a person opened stays open, also after its row left the list. A group goes by its steps, because its place in the reply moves.
export function useOpened(...ids: string[]): [boolean | undefined, (open: boolean | undefined) => void] {
  const [, draw] = useReducer((times: number) => times + 1, 0)
  const set = (open: boolean | undefined) => {
    for (const id of ids) if (open === undefined) opened.delete(id); else opened.set(id, open)
    draw()
  }
  return [ids.map((id) => opened.get(id)).find((open) => open !== undefined), set]
}

export const anyOpen = (group: string): boolean => [...opened].some(([id, open]) => open && id.startsWith(group))

export function Fold({ open, onOpen, children }: { open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  const pause = useContext(PauseFollow)
  return <Press aria-expanded={open} onClick={() => { onOpen(!open); pause?.(!open) }} className="-ml-1 flex min-h-6 max-w-full min-w-0 items-center gap-1 rounded-md px-1 hover:text-ink phone:-my-2.5 phone:min-h-11 pointer-coarse:-my-2.5 pointer-coarse:min-h-11">
    <span className="truncate">{children}</span><Chevron open={open} />
  </Press>
}

const Chevron = ({ open }: { open: boolean }) => <I icon={ArrowRight01Icon} size={12} className={cn('shrink-0 text-mute-2 [transition:transform_.15s]', open && 'rotate-90')} />

// One row for the steps between two texts. While they run it is the live row: it stays in place and only its words change. After, it says what was done.
export function WorkSteps({ reply, bot, steps: { calls, thoughts }, live, word, face, hidden }: { reply: string; bot: Bot; steps: Steps; live?: boolean; word?: string; face?: ReactNode; hidden?: boolean }) {
  const pause = useContext(PauseFollow)
  const [open = false, setOpen] = useOpened(...calls.map((call) => `${reply}.with.${call.id}`))
  const blocked = calls.filter((call) => call.status === 'blocked').map((call) => <Blocked key={call.id} bot={bot} call={call} />)
  if (!live && (hidden || !calls.length)) return blocked
  if (!live && calls.length === 1) return <>
    <ul className="m-0 list-none p-0 text-sm text-body"><Row ids={[`${reply}.${calls[0].id}`, `${reply}.with.${calls[0].id}`]} call={calls[0]} single onOpen={pause} /></ul>
    {blocked}
  </>
  const call = live && !word ? liveCall(calls) : undefined
  const thought = live && !open && headingOf(thoughts.at(-1))
  const label = live ? word ?? (call ? labelOf(call) : 'Thinking') : didLine(calls)
  const trouble = !live && troubleLine(calls)
  return <div className="flex flex-col gap-1">
    {thought && <p className="m-0 flex animate-fade items-start gap-2.5 py-0.5 text-sm text-mute"><ThoughtMark /><span className="line-clamp-4 min-w-0 wrap-anywhere">{thought}</span></p>}
    <Collapsible open={open} onOpenChange={(next) => { setOpen(next); pause?.(next) }} className="@container/work text-sm text-body">
      <CollapsibleTrigger disabled={!calls.length} title={label} className={cn(STEP_LINE, STEP_FOCUS)}>
        {live && (call ? <Square call={call} /> : face)}
        {!live && <Stack calls={calls} />}
        <span role={live ? 'status' : undefined} className="min-w-0 truncate"><span className={cn(live && 'shimmer')}>{label}</span></span>
        {trouble && <span className="shrink-0 text-fail">{trouble}</span>}
        {calls.length > 0 && <Chevron open={open} />}
      </CollapsibleTrigger>
      <CollapsibleContent><ul className="m-0 mt-0.5 flex max-h-[min(18rem,50dvh)] list-none flex-col overflow-y-auto p-0 pl-4">
        {thoughts.map((text, index) => <li key={`thought-${index}`} className="flex gap-2.5 py-0.5"><ThoughtMark /><Md text={text} compact className="min-w-0 text-sm text-mute" /></li>)}
        {calls.map((each) => <Row key={each.id} ids={[`${reply}.${each.id}`]} call={each} onOpen={pause} />)}
      </ul></CollapsibleContent>
    </Collapsible>
    {blocked}
  </div>
}

const STEP_FOCUS = 'focus-visible:bg-hover'
const STEP_LINE = '-ml-1 flex min-h-7 w-fit max-w-full min-w-0 items-center gap-2.5 rounded-lg border-0 bg-transparent py-0.5 pr-2 pl-1 text-left text-inherit enabled:cursor-pointer enabled:hover:bg-tint phone:-my-2 phone:min-h-11 pointer-coarse:-my-2 pointer-coarse:min-h-11'

function Stack({ calls }: { calls: ToolCall[] }) {
  return <span aria-hidden className="flex shrink-0 items-center pl-0.5">
    {toolsOf(calls).slice(-5).map((call, index, all) => <Square key={call.connectionId ?? kindOf(call.tool)} call={call} className={cn('-ml-0.5', index < all.length - 1 && '@max-[420px]/work:hidden')} />)}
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

const ThoughtMark = () => <span aria-hidden className={cn(SQUARE, TONES.memory, 'text-mute')}>{STEP_ICONS.memory}</span>

function Square({ call, className }: { call: ToolCall; className?: string }) {
  const connection = useConnections().data?.find((each) => each.id === call.connectionId)
  const tone = call.status === 'blocked' || (call.status === 'failed' && !triedOnly(call)) ? 'fail' : kindOf(call.tool)
  return <span className={cn(SQUARE, TONES[tone], className)}>
    {connection ? <Glyph name={connectionBrand(connection)} size={13} /> : STEP_ICONS[kindOf(call.tool)]}
  </span>
}

const STATUS: Partial<Record<ToolCall['status'], [string, Mark, string]>> = { failed: ['Failed', 'failed', 'text-fail'], blocked: ['Blocked', 'stopped', 'text-fail'], stopped: ['Stopped', 'stopped', 'text-mute'] }

function Row({ ids, call, single = false, onOpen }: { ids: string[]; call: ToolCall; single?: boolean; onOpen?: (open: boolean) => void }) {
  const [open = false, setOpen] = useOpened(...ids)
  const status = STATUS[call.status]
  const given = call.input?.trim() === '{}' ? undefined : call.input
  const described = call.tool === 'codemode' || (kindOf(call.tool) === 'code' && call.label === call.past)
  const folded = single || described
  const hint = given && !folded && hintOf(given)
  const input = given && (folded ? given : inputShown(given))
  const label = labelOf(call)
  const compact = single && !!(input || call.output)
  const head = <span className={cn('flex min-w-0 gap-2', compact ? 'items-center' : 'items-start')}>
    <Square call={call} />
    <span className={cn('flex min-w-0 items-center gap-x-2 gap-y-0.5 wrap-anywhere', compact ? 'group-data-panel-open/row:flex-wrap' : 'flex-wrap')}>
      <span className={cn('min-w-0', compact && 'truncate group-data-panel-open/row:whitespace-normal', status || call.status === 'running' ? 'text-ink' : 'text-body', call.status === 'running' && 'shimmer')}>{label}</span>
      {hint && !label.includes(hint) && <span className={cn('min-w-0 font-mono text-xs text-mute', compact && 'truncate group-data-panel-open/row:whitespace-normal')}>{hint}</span>}
      {status && <span className={cn('inline-flex shrink-0 items-center gap-1', triedOnly(call) ? 'text-mute' : status[2])}><StatusMark mark={status[1]} label="" size={12} className="text-current" />{status[0]}</span>}
    </span>
  </span>
  const error = (call.status === 'failed' || (call.status === 'blocked' && !call.connectionId)) && call.error && <p className="m-0 pt-1 pl-[30px] wrap-anywhere text-body">{call.error}</p>
  if (!input && !call.output) return <li className="animate-fade py-1">{head}{error}</li>
  return <li className="animate-fade py-0.5"><Collapsible open={open} onOpenChange={(next) => { setOpen(next); onOpen?.(next) }}>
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
