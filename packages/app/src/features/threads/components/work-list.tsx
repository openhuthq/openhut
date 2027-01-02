import { memo, useContext, useRef, type ReactNode } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { agentRow, runLabel } from '@openhut/common/threads/activity.ts'
import { headOf, needsAccess, sameLine, type Line, type Steps } from '@openhut/common/threads/list.ts'
import type { StepUse, ToolCall } from '@openhut/common/threads/thread.ts'
import { CoderMark } from '@/components/coder-mark'
import { Glyph } from '@/components/glyph'
import { STEP_ICONS } from '@/components/icons'
import { Md } from '@/components/markdown'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { connectionBrand } from '@/config/catalog'
import { threadRoute } from '@/config/paths'
import { useConnections } from '@/db/connections'
import { ChatFiles } from '@/features/threads/components/messages'
import { RunTime, type ShownRun } from '@/features/threads/components/run-line'
import { Blocked, Chevron, PauseFollow, useOpened } from '@/features/threads/components/work'
import { headingOf, kindOf, shortLine, stepLine, triedOnly } from '@/features/threads/steps'
import { shownTitle } from '@/features/threads/thread-row'
import { PHONE, useMedia } from '@/lib/media'
import { usePath } from '@/lib/router'
import { cn } from '@/lib/utils'

const LINE = 'flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded-md border-0 bg-transparent px-0.5 py-0 text-left text-sm text-mute enabled:cursor-pointer focus-visible:bg-hover phone:min-h-8 pointer-coarse:min-h-8'
const CUT = 36
const MARK = 'flex size-6 shrink-0 items-center justify-center'
const STATUS: Partial<Record<ToolCall['status'], string>> = { failed: 'Failed', blocked: 'Blocked', stopped: 'Stopped' }

export function WorkList({ reply, arriving, bot, lines, runs, face, folded = false }: { reply: string; arriving?: boolean; bot: Bot; lines: Line[]; runs: ShownRun[]; face?: ReactNode; folded?: boolean }) {
  const initial = useRef(arriving ? 0 : lines.length)
  const end = lines.at(-1)
  return <ul className="m-0 flex list-none flex-col p-0">{lines.map((line, index) => {
    const run = 'run' in line ? runs.find(({ id }) => id === line.run) : undefined
    return <li key={line.spot} data-arrives={index >= initial.current || undefined}>
      {run && 'run' in line && <RunOpens run={run} />}
      {!('run' in line) && <WorkLine reply={reply} bot={bot} line={line} face={face} told={line === end && isLive(line)} only={folded} />}
    </li>
  })}</ul>
}

const isLive = (line: Line): boolean => !!line.preview || ('call' in line ? line.call.status === 'running' : !!line.live)

type Shown = { reply: string; bot: Bot; line: Line; face?: ReactNode; told?: boolean; only?: boolean; whole?: boolean }

// A chunk of a reply makes all its lines again. One is drawn again only when something in it changed. `whole` is a step inside an opened line.
const WorkLine = memo(function WorkLine({ reply, bot, line, face, told = false, only = false, whole }: Shown) {
  const id = `${reply}.with.${line.key}`
  const who = face && <span className={MARK}>{face}</span>
  if ('steps' in line) return <StepsLine id={id} line={line} who={who} told={told}>{(step) => <WorkLine reply={reply} bot={bot} line={step} face={face} whole />}</StepsLine>
  if ('call' in line) {
    const blocked = needsAccess(line.call) && <Blocked bot={bot} call={line.call} />
    return <>{!only && <CallLine id={id} call={line.call} preview={whole ? undefined : line.preview} told={told} whole={whole} />}{blocked && <div className="py-1">{blocked}</div>}</>
  }
  if ('thought' in line) return <ThoughtLine id={id} thought={line.thought} live={line.live} mark={line.live && who} told={told} whole={whole} />
  return 'word' in line && <div className={LINE}>{line.tool || line.coder || line.connectionId ? <StepMark call={line} /> : who ?? <ThoughtMark />}<Words live told={told}>{line.word}</Words></div>
}, (before, after) => before.reply === after.reply && before.bot === after.bot && before.face === after.face && before.told === after.told && before.only === after.only && sameLine(before.line, after.line))

// Opening the group reveals its existing steps together. Only later arrivals unfold individually.
function StepRows({ line, children }: { line: Steps; children: (step: Line) => ReactNode }) {
  const steps = line.now ? [...line.steps, line.now] : line.steps
  const initial = useRef(steps.length)
  return steps.map((step, index) => <div key={step.spot} data-arrives={index >= initial.current || undefined}>{children(step)}</div>)
}

// Everything someone did in one go. While they work it says what they do now, unless it is open, because then its steps do.
function StepsLine({ id, line, who, told, children }: { id: string; line: Steps; who?: ReactNode; told: boolean; children: (step: Line) => ReactNode }) {
  const head = (open: boolean) => {
    const live = line.live && !open
    const { label, hint, call, use, thinks } = headOf(live ? line : { ...line, live: false })
    const mark = call ?? use
    return <>
      {mark ? <StepMark call={mark} /> : (thinks || !line.steps.some((step) => 'thought' in step)) && who || <ThoughtMark />}
      <Words live={live} told={told} kept={!!hint}>{label}</Words>
      {hint && <span className="min-w-0 truncate text-xs text-mute">{hint}</span>}
    </>
  }
  return <Opens id={id} flat head={head}><StepRows line={line}>{children}</StepRows></Opens>
}

const ThoughtMark = () => <span aria-hidden className={MARK}>{STEP_ICONS.memory}</span>

type Used = StepUse & Partial<Pick<ToolCall, 'status'>>
const broke = (call: Used) => call.status === 'blocked' || (call.status === 'failed' && !triedOnly(call as ToolCall))

// A step in an app has its logo, which a failure can't tint.
function StepMark({ call }: { call: Used }) {
  const connection = useConnections().data?.find((each) => each.id === call.connectionId)
  if (call.coder) return <span className={MARK}><CoderMark coder={call.coder} size={16} /></span>
  if (connection) return <span aria-hidden className={cn(MARK, 'opacity-70')}><Glyph name={connectionBrand(connection)} size={16} /></span>
  return <span aria-hidden className={cn(MARK, broke(call) && 'text-fail/60')}>{STEP_ICONS[kindOf(call.tool ?? '')]}</span>
}

// Next to a hint (`kept`) the words keep their width, and the hint is what gets cut.
const Words = ({ live, told, open, kept, children }: { live?: boolean; told?: boolean; open?: boolean; kept?: boolean; children: ReactNode }) => <span role={told ? 'status' : undefined} className={cn(kept ? 'max-w-3/4 shrink-0' : 'min-w-0', open ? 'wrap-anywhere' : 'truncate')}><span className={cn(live && 'shimmer')}>{children}</span></span>

function Opens({ id, head, title, empty, flat, children }: { id: string; head: (open: boolean) => ReactNode; title?: string; empty?: boolean; flat?: boolean; children: ReactNode }) {
  const pause = useContext(PauseFollow)
  const [open = false, setOpen] = useOpened(id)
  return <Collapsible open={open} onOpenChange={(next) => { setOpen(next); pause?.(next) }}>
    <CollapsibleTrigger title={title} className={cn(LINE, 'group/step')}>{head(open)}<Chevron open={open} className={cn(!open && 'opacity-0 group-hover/step:opacity-100 group-focus-visible/step:opacity-100 pointer-coarse:opacity-100')} /></CollapsibleTrigger>
    <CollapsibleContent inert={!open} data-moves="" className="reply-fold"><div className={cn('flex flex-col text-sm', empty && 'hidden', flat ? 'ml-3 border-l border-hair pl-2.5' : 'ml-[30px] gap-1.5 pt-1 pb-1.5')}>{children}</div></CollapsibleContent>
  </Collapsible>
}

function CallLine({ id, call, preview, told, whole }: { id: string; call: ToolCall; preview?: ToolCall; told: boolean; whole?: boolean }) {
  const given = call.input?.trim() === '{}' ? undefined : call.input
  const { label, hint } = (whole ? stepLine : shortLine)(preview ?? call)
  const status = STATUS[call.status]
  const error = (call.status === 'failed' || (call.status === 'blocked' && !call.connectionId)) && call.error
  const inside = !!given || !!call.output || !!error
  // On a phone the words themselves can be cut, and opening shows all of them.
  const opens = useMedia(PHONE) && label.length > CUT ? true : inside
  const head = (open: boolean) => <>
    <StepMark call={call} />
    <Words live={!!preview || call.status === 'running'} told={told} open={open} kept={!!hint}>{label}</Words>
    {hint && <span className="min-w-0 truncate font-mono text-xs text-mute">{hint}</span>}
    {status && <span className="shrink-0 text-xs">{status}</span>}
  </>
  const title = [label, hint].filter(Boolean).join(' ')
  if (!opens) return <div title={title} className={LINE}>{head(false)}</div>
  return <Opens id={id} title={title} head={head} empty={!inside}>
    {error && !call.output?.includes(error) && <p className="m-0 wrap-anywhere text-body">{error}</p>}
    {given && <Detail title="Input" text={given} />}
    {call.output && <Detail title="Output" text={call.output} />}
  </Opens>
}

function ThoughtLine({ id, thought, live, mark, told, whole }: { id: string; thought: string; live?: boolean; mark?: ReactNode; told: boolean; whole?: boolean }) {
  const heading = whole && headingOf(thought, live)
  return <Opens id={id} head={(open) => <>{mark || <ThoughtMark />}<Words live={live} told={told}>{(!open && heading) || (live ? 'Thinking' : 'Thought')}</Words></>}>
    <Md text={thought} compact className="text-sm text-mute" />
  </Opens>
}

function useRunLink({ id, thread, title }: ShownRun) {
  const { agentId } = useContext(ChatFiles)
  const botId = /^\/bots\/([^/]+)/.exec(usePath())?.[1] ?? agentId
  return { href: threadRoute({ botId, threadId: id }), name: shownTitle(title || thread?.title || '') }
}

export function RunOpens({ run, close }: { run: ShownRun; close?: () => void }) {
  const { href, name: title } = useRunLink(run)
  const { detail, label, explain, tone } = agentRow(run, run.isPending)
  const dot = { working: 'bg-sky-600 dark:bg-sky-400', needs: 'bg-wait', failed: 'bg-fail', done: 'bg-pass', stopped: 'bg-mute' }[tone]
  return <a href={href} onClick={close} aria-label={runLabel({ ...run, name: title, word: label, detail })} title={[title, detail].filter(Boolean).join(' · ')} className={cn(LINE, 'no-underline hover:bg-hover', close && 'min-h-11')}>
    <span className={MARK}><CoderMark coder={run.coder} size={16} /></span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate font-medium text-ink">{title}</span>
      {detail && (explain || close) && <span className="line-clamp-2 text-xs wrap-anywhere">{detail}</span>}
    </span>
    <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
      <RunTime {...run} /><span>{label}</span><span aria-hidden className={cn('size-2 rounded-full', dot)} />
    </span>
  </a>
}

function Detail({ title, text }: { title: string; text: string }) {
  return <div className="flex flex-col gap-1">
    <span className="text-xs text-mute">{title}</span>
    <pre className="m-0 overflow-auto max-h-80 rounded-lg bg-sidebar px-2.5 py-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap text-body">{text}</pre>
  </div>
}
