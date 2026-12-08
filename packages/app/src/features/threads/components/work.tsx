import { keepComposerDown } from '@/lib/layout'
import { useState } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { ToolCall, Work } from '@openhut/common/threads/thread.ts'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Glyph } from '@/components/glyph'
import { STEP_ICONS } from '@/components/icons'
import { HIT_44, I, PILL } from '@/components/kit'
import { Orb } from '@/components/orb'
import { agentPath } from '@/config/paths'
import { navigate } from '@/lib/router'
import { toast, toastError } from '@/lib/toast'
import { StatusMark } from '@/components/status-mark'
import { cn } from '@/lib/utils'
import { useAgentsLive } from '@/lib/thread-live'
import { CARD_SHELL } from '@/components/chat-card'
import { Md } from '@/components/markdown'
import { useAgentTools, useConnections, useSetToolPermission } from '@/lib/queries/connections'
import { connectionBrand } from '@/config/catalog'
import { durationOf, hintOf, inputShown, kindOf, runsOf, splitLive, stackOf, summaryOf, troubleOf, type StepKind } from '@/features/threads/steps'

// docked: the reply's status row already shows the running step, so the label would repeat it.
export function WorkLine({ agent, work: all, notes = [], live, answered, docked = false, onRetry }: { agent: Agent; work: Work; notes?: string[]; live: boolean; answered: boolean; docked?: boolean; onRetry?: () => unknown }) {
  const [unfolded, setUnfolded] = useState(false)
  const { finished, running } = splitLive({ work: all, live })
  const { failed, blocked } = troubleOf(finished)
  const now = running && !docked ? running : undefined
  const work = now ? all : finished
  if (!work.calls.length) return null
  const error = work.error !== undefined && answered && <li className="flex flex-wrap items-center gap-2 py-1 text-body"><StatusMark mark="failed" size={12} />{work.error}{onRetry && <RetryButton onRetry={onRetry} />}</li>
  const only = work.calls.length === 1 && !notes.length && !now ? work.calls[0] : undefined
  if (only) return <>
    <ul className="m-0 -ml-1 list-none p-0 pl-1 text-sm text-body"><Row call={only} ms={work.ms} />{error}</ul>
    {only.status === 'blocked' && <Blocked agent={agent} call={only} />}
  </>
  const runs = runsOf(work.calls)
  const folded = unfolded || runs.length <= 8 ? 0 : runs.length - 5
  return <>
    <Collapsible defaultOpen={work.error !== undefined} className="text-sm text-body">
      <CollapsibleTrigger className="group/work -ml-1 flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent py-[3px] pr-2 pl-1 text-left text-inherit hover:bg-tint">
        <Stack calls={work.calls} max={5} className="phone:hidden" />
        <Stack calls={work.calls} max={3} className="hidden phone:flex" />
        {now
          ? <span key={now.id} role="status" className="truncate text-ink motion-safe:animate-[roll_.35s_cubic-bezier(.2,.8,.2,1)]">{now.label}<Dots /></span>
          : <span className="truncate">{summaryOf(finished)}</span>}
        {now && work.calls.length > 1 && <span className="shrink-0 text-mute-2 tabular-nums">· {work.calls.length} steps</span>}
        {work.ms > 10_000 && <span className="shrink-0 text-mute-2">· {durationOf(work.ms)}</span>}
        {failed > 0 && <span className="shrink-0 text-fail">· {failed} failed</span>}
        {blocked > 0 && <span className="shrink-0 text-fail">· {blocked} blocked</span>}
        <I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute-2 [transition:transform_.15s] group-data-panel-open/work:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent><ul className="mt-1 mr-0 mb-0.5 ml-[9px] flex list-none flex-col gap-0.5 border-l-[1.5px] border-hair py-0.5 pr-0 pl-3">
        {notes.map((note, index) => <li key={`note-${index}`} className="py-[3px] text-mute"><Md text={note} compact className="text-sm text-mute" /></li>)}
        {folded > 0 && <li><Button type="button" variant="bare" className="-ml-1 rounded-md px-1 py-1 text-mute hover:bg-tint" onClick={() => setUnfolded(true)}>{runs.slice(0, folded).flat().length} earlier steps</Button></li>}
        {runs.slice(folded).map((run) => run.length > 1 ? <Repeats key={run[0].id} run={run} /> : <Row key={run[0].id} call={run[0]} />)}
        {error}
      </ul></CollapsibleContent>
    </Collapsible>
    {work.calls.filter((call) => call.status === 'blocked').map((call) => <Blocked key={call.id} agent={agent} call={call} />)}
  </>
}

const DELAYS = ['[animation-delay:0s]', '[animation-delay:.2s]', '[animation-delay:.4s]']

function Stack({ calls, max, className }: { calls: ToolCall[]; max: number; className: string }) {
  const { hidden, squares } = stackOf(calls, max)
  return <span className={cn('flex shrink-0 items-center pl-1.5', className)}>
    {hidden > 0 && <span className={cn(SQUARE, '-ml-1.5 w-7 pr-1.5 text-[10px] font-semibold text-mute bg-[color-mix(in_oklab,var(--ink)_8%,var(--canvas))]')}>+{hidden}</span>}
    {squares.map((square) => <Square key={square.key} call={square.call} count={square.count} className={cn('-ml-1.5 motion-safe:animate-[pop_.4s_cubic-bezier(.34,1.56,.64,1)]', square.count > 1 && 'mr-1.5')} />)}
  </span>
}

function Dots() {
  return <span aria-hidden="true">{DELAYS.map((delay) => <span key={delay} className={cn('motion-safe:animate-[dot_1.2s_infinite]', delay)}>.</span>)}</span>
}

export type Thought = { text: string; state?: 'streaming' | 'done'; ms?: number }

export function Thoughts({ thoughts, live }: { thoughts: Thought[]; live: boolean }) {
  if (!thoughts.some((each) => each.text.trim())) return null
  if (live && thoughts.at(-1)?.state === 'streaming') return <span className="text-sm text-body" role="status">Thinking</span>
  const ms = thoughts.reduce((sum, each) => sum + (each.ms ?? 0), 0)
  return <span className="text-sm text-mute">{ms >= 1000 ? `Thought for ${durationOf(ms)}` : 'Thought'}</span>
}

// More than one sub-agent at once: one row each, so a long hand-off shows what is still running.
export function SubagentRows({ agentId }: { agentId: string }) {
  const children = useAgentsLive().get(agentId)?.subagents ?? []
  if (children.length < 2) return null
  return <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-sm">
    {children.map((child) => <li key={child.id} className="flex min-w-0 items-center gap-2 py-[3px]">
      {child.status === 'working' ? <Orb state="working" size={16} /> : <StatusMark mark={child.status === 'done' ? 'done' : 'failed'} size={12} />}
      <span className={cn('min-w-0 truncate', child.status === 'working' ? 'text-body' : 'text-mute')}>Sub-agent: {child.title}</span>
    </li>)}
  </ul>
}

const SQUARE = 'relative flex h-[22px] min-w-[22px] shrink-0 items-center justify-center gap-0.5 rounded-[6px] shadow-[0_0_0_2px_var(--canvas)]'

const TONES: Record<StepKind | 'fail', string> = {
  web: 'text-[oklch(66%_.19_250)] bg-[color-mix(in_oklab,oklch(66%_.19_250)_26%,var(--canvas))]',
  find: 'text-[oklch(64%_.19_285)] bg-[color-mix(in_oklab,oklch(64%_.19_285)_26%,var(--canvas))]',
  file: 'text-[oklch(74%_.17_70)] bg-[color-mix(in_oklab,oklch(74%_.17_70)_26%,var(--canvas))]',
  code: 'text-[oklch(68%_.19_150)] bg-[color-mix(in_oklab,oklch(68%_.19_150)_26%,var(--canvas))]',
  memory: 'text-[oklch(67%_.2_350)] bg-[color-mix(in_oklab,oklch(67%_.2_350)_26%,var(--canvas))]',
  task: 'text-[oklch(68%_.14_200)] bg-[color-mix(in_oklab,oklch(68%_.14_200)_26%,var(--canvas))]',
  app: 'text-[oklch(64%_.2_305)] bg-[color-mix(in_oklab,oklch(64%_.2_305)_26%,var(--canvas))]',
  other: 'text-[oklch(70%_.18_40)] bg-[color-mix(in_oklab,oklch(70%_.18_40)_26%,var(--canvas))]',
  fail: 'text-fail bg-[color-mix(in_oklab,var(--fail)_22%,var(--canvas))]',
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

function Row({ call, ms }: { call: ToolCall; ms?: number }) {
  const status = call.status === 'failed' || call.status === 'blocked' ? STATUS[call.status] : undefined
  const hint = call.input && hintOf(call.input)
  const input = call.input && inputShown(call.input)
  const head = <span className="flex min-w-0 items-center gap-2">
    <Square call={call} />
    <span className={cn('shrink-0', status || call.status === 'running' ? 'text-ink' : 'text-body')}>{labelOf(call)}{call.status === 'running' && <Dots />}</span>
    {hint && <span className="min-w-0 truncate font-mono text-xs text-mute-2">{hint}</span>}
    {ms !== undefined && ms > 10_000 && <span className="shrink-0 text-mute-2">· {durationOf(ms)}</span>}
    {status && <span className="inline-flex shrink-0 items-center gap-1 text-fail"><StatusMark mark={status[1]} size={12} />{status[0]}</span>}
  </span>
  const error = call.status === 'failed' && call.error && <p className="m-0 pt-1 pl-[30px] text-body">{call.error}</p>
  if (!input && !call.output) return <li className="py-1">{head}{error}</li>
  return <li className="py-0.5"><Collapsible>
    <CollapsibleTrigger className="group/row -ml-1 flex w-full min-w-0 cursor-pointer items-center rounded-md border-0 bg-transparent px-1 py-0.5 text-left text-inherit hover:bg-tint">{head}<I icon={ArrowRight01Icon} size={11} className="ml-1.5 shrink-0 text-mute-2 opacity-0 group-hover/row:opacity-100 group-data-panel-open/row:rotate-90 group-data-panel-open/row:opacity-100" /></CollapsibleTrigger>
    {error}
    <CollapsibleContent><div className="mt-1.5 mb-1 ml-[30px] flex flex-col gap-1.5">
      {input && <Detail title="Input" text={input} />}
      {call.output && <Detail title="Output" text={call.output} />}
    </div></CollapsibleContent>
  </Collapsible></li>
}

function Repeats({ run }: { run: ToolCall[] }) {
  const hints = run.flatMap((call) => (call.input && hintOf(call.input)) || [])
  return <li className="py-0.5"><Collapsible>
    <CollapsibleTrigger className="group/row -ml-1 flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-1 py-0.5 text-left text-inherit hover:bg-tint">
      <Square call={run[0]} />
      <span className="shrink-0 text-body">{run[0].past} <span className="text-mute-2 tabular-nums">×{run.length}</span></span>
      {hints.length > 0 && <span className="min-w-0 truncate font-mono text-xs text-mute-2">{hints.join(', ')}</span>}
      <I icon={ArrowRight01Icon} size={11} className="shrink-0 text-mute-2 opacity-0 group-hover/row:opacity-100 group-data-panel-open/row:rotate-90 group-data-panel-open/row:opacity-100" />
    </CollapsibleTrigger>
    <CollapsibleContent><ul className="m-0 ml-[11px] flex list-none flex-col gap-0.5 p-0 pl-0">
      {run.map((call) => <Row key={call.id} call={call} />)}
    </ul></CollapsibleContent>
  </Collapsible></li>
}

export function StopButton({ name, onStop }: { name: string; onStop: () => void }) {
  return <Button type="button" variant="bare" aria-label={`Stop ${name}`} title={`Stop ${name}`} className={cn(HIT_44, 'ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-soft not-disabled:hover:bg-mid')} onClick={() => { keepComposerDown(); onStop() }}><span className="block size-2 rounded-[1.5px] bg-ink" /></Button>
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
  return <div className={cn(CARD_SHELL, 'flex-row flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5')}>
    <Square call={call} />
    {connectionId ? <AppBlocked agent={agent} call={call} connectionId={connectionId} /> : <span className="min-w-0 flex-1 text-[13px] text-ink">{call.error}</span>}
  </div>
}

const NOW_SET = { allow: 'Always allow', ask: 'Ask first' }

function AppBlocked({ agent, call, connectionId }: { agent: Agent; call: ToolCall; connectionId: string }) {
  const now = useAgentTools({ agentId: agent.id, connectionId }).data?.find((tool) => tool.name === call.tool)?.permission
  if (now) return <span className="min-w-0 flex-1 text-[13px] text-mute">{call.label} was set to Never. It’s {NOW_SET[now]} now.</span>
  return <>
    <span className="min-w-0 flex-1 text-[13px] text-ink">{call.label} is set to Never</span>
    <span className="flex shrink-0 gap-1.5">
      {call.kind === 'read' && agent.canEdit && <AllowReads agent={agent} connectionId={connectionId} app={call.app ?? 'the app'} />}
      <Button type="button" variant="ghost" className={PILL} onClick={() => navigate(`${agentPath({ agentId: agent.id, dialog: 'apps', detail: connectionId })}#${encodeURIComponent(call.tool)}`)}>Change permission</Button>
    </span>
  </>
}

function AllowReads({ agent, connectionId, app }: { agent: Agent; connectionId: string; app: string }) {
  const tools = useAgentTools({ agentId: agent.id, connectionId })
  const set = useSetToolPermission()
  const reads = tools.data?.filter((tool) => tool.group === 'read').map((tool) => tool.name) ?? []
  const allow = () => set.mutate({ agentId: agent.id, connectionId, tools: reads, permission: 'allow' }, { onSuccess: () => toast(`${agent.name} may read ${app} now. Ask again.`), onError: toastError })
  return <Button type="button" variant="secondary" className={PILL} disabled={!reads.length || set.isPending} onClick={allow}>Allow reads</Button>
}
