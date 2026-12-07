import type { ReactNode } from 'react'
import { ArrowExpand01Icon, ArrowRight01Icon, Message01Icon, PlusSignIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Progress, PrState } from '@openhut/common/threads/progress.ts'
import { GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { Face } from '@/components/agent-face'
import { Dot, HOVER, I } from '@/components/kit'
import { agentState } from '@/components/status-badge'
import { StatusMark, type Mark } from '@/components/status-mark'
import { Glyph } from '@/components/glyph'
import { agentPath, threadRoute } from '@/config/paths'
import { useThreads } from '@/features/threads/api/threads'
import { ThreadFaces, useRows } from '@/features/threads/components/thread-list'
import { useAgents } from '@/lib/queries/agents'
import { repliedAt, shownTitle, sideThreads, unread, type Row } from '@/features/threads/sidebar'
import { memberOf } from '@/lib/places'
import { ago } from '@/lib/format'
import { navigate, open } from '@/lib/router'
import { cn } from '@/lib/utils'

const FIRST: Record<string, number> = { needs_you: 0, in_review: 1, working: 2 }
const MARK = { needs_you: 'needs', working: 'working', in_review: 'review', done: 'done' } as const
const PR_WORD: Record<PrState, string> = { open: 'Open', merged: 'Merged', closed: 'Closed', gone: 'Deleted' }
const PR_ICON: Record<PrState, { icon: IconSvgElement; tone: string }> = {
  open: { icon: GitPullRequestIcon, tone: 'text-hue-green' },
  merged: { icon: GitMergeIcon, tone: 'text-hue-violet' },
  closed: { icon: GitPullRequestClosedIcon, tone: 'text-fail' },
  gone: { icon: GitPullRequestClosedIcon, tone: 'text-mute' },
}
const CARD_ROW = 'flex h-10 w-full shrink-0 items-center gap-2.5 rounded-none px-3 text-left text-[14px] font-normal text-ink no-underline hover:bg-hover'
const ROW = cn('flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] font-normal text-ink no-underline', HOVER)

export function Overview({ agent, threadId, browsing, preview, onBrowser }: { agent: Agent; threadId: string; browsing: boolean; preview?: ReactNode; onBrowser?: () => void }) {
  const threads = useThreads()
  const all = sideThreads((threads.data ?? []).filter((thread) => thread.id !== agent.id && memberOf({ thread, agentId: agent.id })))
  const rows = useRows([...all].sort((one, other) => Date.parse(repliedAt(other)) - Date.parse(repliedAt(one))))
  if (threads.isPending) return <OverviewSkeleton bare />
  const inWork = (row: Row) => row.thread.progress && row.thread.progress.state !== 'done' ? row.thread.progress : undefined
  const working = rows.filter(inWork).sort((one, other) => FIRST[inWork(one)?.state ?? ''] - FIRST[inWork(other)?.state ?? ''])
  const recent = rows.filter((row) => !inWork(row)).slice(0, 3)
  const listed = [...working, ...recent]
  const shown = listed.some((row) => row.thread.id === threadId) ? listed : [...listed, ...rows.filter((row) => row.thread.id === threadId)]
  const progress = (threads.data ?? []).find((thread) => thread.id === threadId)?.progress ?? null
  const prs = progress?.links.filter((link) => link.kind === 'pr') ?? []
  const issues = progress?.links.filter((link) => link.kind === 'issue') ?? []
  return <div className="flex flex-col gap-5">
    <Group title="Threads" onMore={rows.length > shown.length ? () => open(`threads:${agent.id}`) : undefined}>
      <a href={threadRoute({ agentId: agent.id, threadId: agent.id })} aria-current={threadId === agent.id ? 'page' : undefined} className={cn(CARD_ROW, threadId === agent.id && 'font-medium')}>
        <I icon={Message01Icon} size={15} className="shrink-0 text-mute" /><span className="min-w-0 flex-1 truncate">Main chat</span>
      </a>
      {shown.map((row) => <ThreadLine key={row.thread.id} row={row} progress={inWork(row)} active={row.thread.id === threadId} />)}
      <Button type="button" variant="bare" onClick={() => navigate(`${agentPath({ agentId: agent.id })}?new`)} className={cn(CARD_ROW, 'justify-start text-mute')}>
        <I icon={PlusSignIcon} size={14} className="shrink-0" />New thread
      </Button>
    </Group>
    {threadId !== 'new' && <>
      {onBrowser && <Fold title="Computer" open={browsing} note={<span className="flex items-center gap-1.5">{browsing && <Dot tone="on" />}{browsing ? 'Browsing' : 'Asleep'}</span>}>
        <div className="relative">
          {preview}
          <Tooltip label="Open larger"><Button type="button" variant="bare" aria-label="Open computer larger" onClick={onBrowser} className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-md bg-card/80 p-0 text-mute hover:text-ink"><I icon={ArrowExpand01Icon} size={14} /></Button></Tooltip>
        </div>
      </Fold>}
      {progress && progress.steps.length > 0 && <Fold title="Progress" note={`${progress.steps.filter((step) => step.done).length} of ${progress.steps.length}`} peek={<Step step={progress.steps.find((step) => !step.done) ?? progress.steps[progress.steps.length - 1]} />}>
        {progress.steps.map((step, index) => <Step key={index} step={step} />)}
      </Fold>}
      {progress && progress.links.length > 0 && <Fold title="Links" open note={String(progress.links.length)}>
        {prs.map((pr) => { const state = (pr.state ?? 'open') as PrState; return <a key={pr.url} href={pr.url} target="_blank" rel="noreferrer" className={CARD_ROW}>
          <span className={cn('flex shrink-0', PR_ICON[state].tone)}><I icon={PR_ICON[state].icon} size={15} /></span>
          <span className="min-w-0 flex-1 truncate">{pr.title ?? pr.url.split('/').slice(3, 5).join('/')}</span>
          <span className="shrink-0 text-[12.5px] text-mute-2 tabular-nums">{pr.label} · {PR_WORD[state]}</span>
        </a> })}
        {issues.map((issue) => <a key={issue.url} href={issue.url} target="_blank" rel="noreferrer" className={CARD_ROW}>
          <span className="grid size-[15px] shrink-0 place-items-center"><Glyph name="linear" size={13} /></span>
          <span className="min-w-0 flex-1 truncate">{issue.title ?? issue.label}</span>
          {issue.title && <span className="shrink-0 font-mono text-[12px] text-mute-2">{issue.label}</span>}
        </a>)}
      </Fold>}
    </>}
  </div>
}

const CARD = 'flex flex-col divide-y-[0.5px] divide-hair overflow-hidden rounded-lg border-[0.5px] border-hair bg-card'

function Step({ step }: { step: { text: string; done: boolean } }) {
  return <span className={cn(CARD_ROW, 'hover:bg-transparent', step.done && 'text-mute')}>
    <StatusMark mark={step.done ? 'done' : 'todo'} /><span className={cn('min-w-0 flex-1 truncate', step.done && 'line-through decoration-mute-2')}>{step.text}</span>
  </span>
}

// Collapsed: the header (and a one-row peek); open: the whole card.
function Fold({ title, note, peek, open, children }: { title: string; note: ReactNode; peek?: ReactNode; open?: boolean; children: ReactNode }) {
  return <details open={open} className="group flex flex-col">
    <summary aria-label={title} className="flex cursor-pointer list-none flex-col gap-2 [&::-webkit-details-marker]:hidden">
      <div className="flex h-5 items-center gap-1 px-1 text-[13px]/[18px] text-mute hover:text-ink">
        <h3 className="m-0 text-[13px]/[18px] font-normal">{title}</h3>
        <I icon={ArrowRight01Icon} size={12} className="transition-transform group-open:rotate-90" />
        <span className="ml-auto tabular-nums">{note}</span>
      </div>
      {peek && <div className={cn(CARD, 'group-open:hidden')}>{peek}</div>}
    </summary>
    <div className={cn(CARD, 'mt-2')}>{children}</div>
  </details>
}

function ThreadLine({ row, progress, active }: { row: Row; progress: Progress | undefined; active: boolean }) {
  const { thread } = row
  return <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-current={active ? 'page' : undefined} className={cn(CARD_ROW, active && 'font-medium')}>
    <StatusMark mark={progress ? MARK[progress.state] : markOf(row)} />
    <span className="min-w-0 flex-1 truncate">{shownTitle(thread.title)}</span>
    <span className="shrink-0 text-[12.5px] font-normal text-mute-2 tabular-nums">{ago(thread.updatedAt)}</span>
  </a>
}

function markOf({ thread, status }: Row): Mark | null {
  if (status === 'needs' || status === 'working' || status === 'failed') return status
  return unread(thread) ? 'unread' : null
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-1">
    <div className="flex h-7 items-center px-2.5"><h3 className="m-0 text-[12px]/[16px] font-medium text-mute">{title}</h3></div>
    {children}
  </section>
}

export function SpacePanel({ thread }: { thread: { title: string; members: string[] } }) {
  const name = shownTitle(thread.title)
  const all = useAgents().data ?? []
  const agents = thread.members.flatMap((id) => all.find((agent) => agent.id === id) ?? [])
  return <>
    <div className="flex h-[60px] shrink-0 items-center gap-2.5 pr-3 pl-[22px]">
      <ThreadFaces ids={agents.map((agent) => agent.id)} size={32} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px]/[18px] font-medium text-ink">{name}</span>
        <span className="truncate text-[12px]/[16px] text-mute">One shared chat · tag an agent with @</span>
      </span>
    </div>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pt-2 pb-4">
      <Section title="Agents">
        {agents.map((agent) => <a key={agent.id} href={agentPath({ agentId: agent.id })} className={ROW}>
          <Face agent={agent} size={20} snug /><span className="min-w-0 flex-1 truncate">{agent.name}</span>{agentState(agent) === 'running' && <Dot tone="on" role="img" aria-label="Running" title="Running" />}
        </a>)}
      </Section>
    </div>
  </>
}


function Group({ title, note, onMore, children }: { title: string; note?: string; onMore?: () => void; children: ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-2">
    <div className="flex h-5 items-center px-1">
      <h3 className="m-0 text-[13px]/[18px] font-normal text-mute">{title}</h3>
      {onMore && <Button type="button" variant="bare" onClick={onMore} className="ml-auto h-5 px-0 text-[13px] font-normal text-mute hover:text-ink">See all</Button>}
      {note && <span className="ml-auto text-[13px]/[18px] text-mute tabular-nums">{note}</span>}
    </div>
    <div className={CARD}>{children}</div>
  </section>
}

const BAR = 'block animate-pulse rounded-md bg-soft'

// Same shape as the overview (a Threads card of four rows, then two section headers), so nothing moves when it lands.
export function OverviewSkeleton({ bare }: { bare?: boolean }) {
  const body = <div aria-hidden className="flex animate-[fadein_.2s_ease-out_.3s_both] flex-col gap-5">
    <div className="flex flex-col gap-2"><i className={cn(BAR, 'mx-1 h-3 w-16')} /><div className="flex flex-col divide-y-[0.5px] divide-hair overflow-hidden rounded-lg border-[0.5px] border-hair bg-card">
      {['w-24', 'w-44', 'w-40', 'w-36', 'w-24'].map((width, index) => <span key={index} className="flex h-10 items-center gap-2.5 px-3"><i className={cn(BAR, 'size-4 rounded-full')} /><i className={cn(BAR, 'h-3', width)} /></span>)}
    </div></div>
    <i className={cn(BAR, 'mx-1 h-3 w-20')} />
  </div>
  return bare ? body : <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 pt-[18px] pb-4">{body}</div>
}
