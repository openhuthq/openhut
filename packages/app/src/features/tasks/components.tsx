import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AlertCircleIcon, ArrowDown01Icon, ArrowRight01Icon, ArrowUp01Icon, ArrowUp02Icon, ArrowUpRight01Icon, Cancel01Icon, CancelCircleIcon, CheckmarkCircle02Icon, CircleDotIcon, CircleIcon, GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestIcon, Loading02Icon, MoreHorizontalIcon, PlusSignIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyScene, SceneLoading } from '@/components/empty-art'
import { ErrorNote } from '@/components/error-note'
import { HOVER, I } from '@/components/kit'
import { Glyph } from '@/components/glyph'
import { Face } from '@/components/agent-face'
import { PersonFace } from '@/components/custom/person-face'
import { ago } from '@/lib/format'
import { useMoreBelow } from '@/lib/more-below'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { useAddNote, useMoveTask, useTask } from '@/features/tasks/api'
import { activityLine, canReopen, issueTip, cardItems, cardLine, CHECKS_WORD, groupTasks, noteText, openCount, PR_WORD, prTip, savedCollapsed, STATE_LABEL, toggleCollapsed, when, exactly, type Teammate } from '@/features/tasks/model'
import type { Task, TaskActivity, TaskDetail, TaskIssue, TaskPr, TaskPrState, TaskState } from '@openhut/common/tasks.ts'

const STATE_ICON: Record<TaskState, { icon: IconSvgElement; tone: string }> = {
  blocked: { icon: AlertCircleIcon, tone: 'text-fail' },
  review: { icon: CircleDotIcon, tone: 'text-hue-blue' },
  doing: { icon: Loading02Icon, tone: 'text-hue-amber' },
  todo: { icon: CircleIcon, tone: 'text-mute' },
  done: { icon: CheckmarkCircle02Icon, tone: 'text-hue-green' },
  canceled: { icon: CancelCircleIcon, tone: 'text-mute' },
}
const PR_ICON: Record<TaskPrState, { icon: IconSvgElement; tone: string }> = {
  open: { icon: GitPullRequestIcon, tone: 'text-hue-green' },
  merged: { icon: GitMergeIcon, tone: 'text-hue-violet' },
  closed: { icon: GitPullRequestClosedIcon, tone: 'text-fail' },
  gone: { icon: GitPullRequestClosedIcon, tone: 'text-mute' },
}
const CHECK_ICON = { passing: { icon: Tick02Icon, tone: 'text-hue-green' }, failing: { icon: Cancel01Icon, tone: 'text-fail' }, pending: { icon: Loading02Icon, tone: 'text-mute' } }
const BAR = 'flex h-[52px] shrink-0 items-center gap-1 border-b border-hair px-4'
const BAR_ICON = cn('grid size-7 shrink-0 place-items-center rounded-md border-0 bg-transparent p-0 text-mute hover:text-ink disabled:opacity-40 data-popup-open:bg-soft', HOVER)
const WIDE = 760

export function StateIcon({ state, size = 16 }: { state: TaskState; size?: number }) {
  return <span className={cn('inline-flex shrink-0', STATE_ICON[state].tone)}><I icon={STATE_ICON[state].icon} size={size} /></span>
}

function Close({ onClose }: { onClose: () => void }) {
  return <Button type="button" variant="bare" aria-label="Close" title="Close" onClick={onClose} className={BAR_ICON}><I icon={Cancel01Icon} size={15} /></Button>
}

function IssueChip({ issue }: { issue: TaskIssue }) {
  return <span title={issueTip(issue)} className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[5px] bg-soft px-1 font-mono text-[11px] text-body">
    <Glyph name="linear" size={10} />{issue.key}
  </span>
}

function PrChip({ pr }: { pr: Pick<TaskPr, 'number' | 'state' | 'checks'> }) {
  return <span title={prTip(pr)} className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[5px] bg-soft px-1 text-[11.5px] text-body tabular-nums">
    <span className={cn('flex', PR_ICON[pr.state].tone)}><I icon={PR_ICON[pr.state].icon} size={11} /></span>#{pr.number}
  </span>
}

export function TasksList({ agent, tasks, error, onOpen, onClose }: { agent: Agent; tasks: Task[] | undefined; error: string | undefined; onOpen: (taskId: string) => void; onClose: () => void }) {
  const [collapsed, setCollapsed] = useState(() => savedCollapsed({ agentId: agent.id, storage: () => localStorage }))
  const [showOlder, setShowOlder] = useState(false)
  const list = useMoreBelow<HTMLDivElement>()
  const toggle = (id: string) => setCollapsed(toggleCollapsed({ agentId: agent.id, collapsed, id, storage: () => localStorage }))
  const open = tasks ? openCount(tasks) : 0
  const { groups, older } = groupTasks({ tasks: tasks ?? [] })
  return <div className="flex min-h-0 flex-1 flex-col gap-2.5">
    <div className="flex items-center gap-1.5 text-[12px]/[16px] text-mute">Tasks{open > 0 && <span className="text-mute-2 tabular-nums">· {open} open</span>}
      <Button type="button" variant="bare" aria-label="Close" title="Close" onClick={onClose} className={cn('-my-1 -mr-1.5 ml-auto grid size-6 place-items-center rounded-md text-mute hover:text-ink', HOVER)}><I icon={Cancel01Icon} size={14} /></Button>
    </div>
    <ErrorNote message={error} />
    {!tasks && !error && <SceneLoading />}
    {tasks && !tasks.length && <EmptyScene kind="activity" title="No tasks yet" line={`${agent.name} adds tasks as it works.`} />}
    {tasks && tasks.length > 0 && <div ref={list.ref} className={cn('no-scrollbar -mx-2.5 flex min-h-0 flex-1 flex-col gap-px overflow-y-auto', list.more && '[mask-image:linear-gradient(to_bottom,#000_calc(100%-56px),transparent)]')}>
      {groups.map((group) => <section key={group.id} aria-label={group.label} className="flex flex-col gap-px [&+&]:mt-2.5">
        <Button type="button" variant="bare" aria-expanded={!collapsed.includes(group.id)} onClick={() => toggle(group.id)}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-soft px-2.5 text-left text-[13px] font-medium text-ink hover:bg-picked">
          {group.label}<span className="font-normal text-mute tabular-nums">{group.tasks.length}</span>
          <I icon={collapsed.includes(group.id) ? ArrowRight01Icon : ArrowDown01Icon} size={14} className="ml-auto shrink-0 text-mute" />
        </Button>
        {!collapsed.includes(group.id) && group.tasks.map((task) => <TaskRow key={task.id} task={task} onOpen={() => onOpen(task.id)} />)}
      </section>)}
      {older.length > 0 && <section aria-label="Older" className="mt-2.5 flex flex-col gap-px">
        <Button type="button" variant="bare" aria-expanded={showOlder} onClick={() => setShowOlder(!showOlder)} className={cn('flex h-[30px] items-center gap-2.5 rounded-md px-2.5 text-left text-[12px] text-mute', HOVER)}>
          <span className="grid w-4 shrink-0 place-items-center"><I icon={ArrowRight01Icon} size={12} className={cn('transition-transform', showOlder && 'rotate-90')} /></span>{showOlder ? 'Hide older' : `Show ${older.length} older`}
        </Button>
        {showOlder && older.map((task) => <TaskRow key={task.id} task={task} faded onOpen={() => onOpen(task.id)} />)}
      </section>}
    </div>}
  </div>
}

function TaskRow({ task, faded, onOpen }: { task: Task; faded?: boolean; onOpen: () => void }) {
  const blocked = task.state === 'blocked' && task.blockedOn
  return <Button type="button" variant="bare" onClick={onOpen}
    className={cn('flex w-full shrink-0 gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-ink', HOVER, blocked ? 'min-h-[52px] items-start py-2' : 'h-[38px] items-center')}>
    <span className={cn('flex', blocked && 'pt-px')}><StateIcon state={task.state} /></span>
    <span className="grid min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-1.5"><span className={cn('truncate', faded && 'text-mute')}>{task.title}</span>{task.prs.map((pr) => <PrChip key={pr.url} pr={pr} />)}{task.issues.map((issue) => <IssueChip key={issue.url} issue={issue} />)}</span>
      {blocked && <span className="truncate text-[12px]/[17px] text-body">{task.blockedOn}</span>}
    </span>
    <span className="ml-auto shrink-0 text-[12px] text-mute tabular-nums">{ago(task.updatedAt)}</span>
  </Button>
}

export function TaskPane({ agent, taskId, order, onStep, onList, onClose }: { agent: Agent; taskId: string; order: string[]; onStep: (taskId: string) => void; onList: () => void; onClose: () => void }) {
  const task = useTask(taskId)
  const move = useMoveTask(taskId)
  const [wide, setWide] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = body.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => { if (entry) setWide(entry.contentRect.width > WIDE) })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const data = task.data
  const at = order.indexOf(taskId)
  return <div className="flex min-h-0 flex-1 flex-col">
    <header className={BAR}>
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
        <Button type="button" variant="bare" data-back onClick={onList} className="h-7 shrink-0 rounded-md px-1.5 text-[13px] text-mute hover:bg-hover hover:text-ink">Tasks</Button>
        <I icon={ArrowRight01Icon} size={12} className="shrink-0 text-mute-2" />
        <span className="min-w-0 truncate text-ink">{data?.title}</span>
      </nav>
      {at >= 0 && <span className="mr-1 text-[12px] text-mute tabular-nums">{at + 1} / {order.length}</span>}
      <Button type="button" variant="bare" aria-label="Next task" title="Next task" disabled={at < 0 || at >= order.length - 1} onClick={() => onStep(order[at + 1])} className={BAR_ICON}><I icon={ArrowDown01Icon} size={15} /></Button>
      <Button type="button" variant="bare" aria-label="Previous task" title="Previous task" disabled={at <= 0} onClick={() => onStep(order[at - 1])} className={BAR_ICON}><I icon={ArrowUp01Icon} size={15} /></Button>
      {data && agent.canEdit && <DropdownMenu>
        <DropdownMenuTrigger aria-label="More" title="More" className={BAR_ICON}><I icon={MoreHorizontalIcon} size={15} /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canReopen(data.state)
            ? <DropdownMenuItem disabled={move.isPending} onClick={() => move.mutate('todo', { onError: toastError })}>Reopen</DropdownMenuItem>
            : <DropdownMenuItem disabled={move.isPending} onClick={() => move.mutate('canceled', { onError: toastError })}>Cancel task</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>}
      <Close onClose={onClose} />
    </header>
    <div ref={body} className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
      <ErrorNote message={task.error?.message} />
      {data && <Detail agent={agent} task={data} wide={wide} />}
    </div>
  </div>
}

export function Detail({ agent, task, wide, notes = true }: { agent: Teammate; task: TaskDetail; wide: boolean; notes?: boolean }) {
  return <div className={cn('mx-auto flex gap-12 px-8 pt-8 pb-6', wide ? 'max-w-[1040px]' : 'max-w-[640px]')}>
    <article className="flex min-w-0 flex-1 flex-col">
      <h1 className="m-0 text-[22px]/[30px] font-semibold text-ink">{task.title}</h1>
      <p className="m-0 mt-2 flex min-w-0 items-center gap-1.5 text-[13px] text-mute">
        {!wide && <span className="inline-flex shrink-0 items-center gap-1.5 text-ink"><StateIcon state={task.state} size={14} />{STATE_LABEL[task.state]}<span className="text-mute">·</span></span>}
        <span className="truncate">Added by {agent.name} <When at={task.createdAt} /> · from {task.origin.label}</span>
      </p>
      {task.state === 'blocked' && task.blockedOn && <p className="m-0 mt-3 flex items-center gap-2 text-[14px] text-ink"><StateIcon state="blocked" size={15} />{task.blockedOn}</p>}
      {task.details && <p className="m-0 mt-5 text-[14px]/[1.6] whitespace-pre-wrap text-ink">{task.details}</p>}
      {!wide && task.prs.length > 0 && <Section title="Pull requests"><PrRows prs={task.prs} /></Section>}
      {!wide && task.issues.length > 0 && <Section title="Linear issues"><IssueRows issues={task.issues} /></Section>}
      <section aria-label="Activity" className="mt-8 flex flex-col border-t border-hair pt-5">
        <h2 className="m-0 mb-3 text-[14px]/[20px] font-medium text-ink">Activity</h2>
        <div className="relative flex flex-col before:absolute before:top-0 before:bottom-6 before:left-[31.5px] before:w-px before:bg-mid">
          <ol className="m-0 flex list-none flex-col p-0">
            <EventRow badge={<I icon={PlusSignIcon} size={16} />} by={{ kind: 'agent', id: agent.id, name: agent.name }} agent={agent} text="added this task" at={task.createdAt} />
            {task.activity.map((item) => <ActivityRow key={item.id} agent={agent} item={item} />)}
          </ol>
          {notes && <NoteBox key={task.id} taskId={task.id} />}
        </div>
      </section>
    </article>
    {wide && <aside className="flex w-[240px] shrink-0 flex-col pt-1">
      {task.prs.length > 0 && <Section title="Pull requests" first><PrRows prs={task.prs} side /></Section>}
      {task.issues.length > 0 && <Section title="Linear issues" first={!task.prs.length}><IssueRows issues={task.issues} side /></Section>}
      <Section title="Properties" first={!task.prs.length && !task.issues.length}>
        <span className="flex h-7 items-center gap-2 text-[13px] text-ink"><StateIcon state={task.state} size={14} />{STATE_LABEL[task.state]}</span>
      </Section>
    </aside>}
  </div>
}

function Section({ title, first, children }: { title: string; first?: boolean; children: ReactNode }) {
  return <section aria-label={title} className={cn('flex flex-col', !first && 'mt-6')}>
    <h2 className="m-0 mb-1.5 text-[12px]/[16px] font-medium text-mute">{title}</h2>
    {children}
  </section>
}

function PrRows({ prs, side }: { prs: TaskPr[]; side?: boolean }) {
  return <ul className="m-0 flex list-none flex-col p-0">
    {prs.map((pr) => {
      const kind = PR_ICON[pr.state]
      const checks = pr.state === 'open' && pr.checks ? CHECK_ICON[pr.checks] : undefined
      return <li key={pr.url}><a href={pr.url} target="_blank" rel="noreferrer" title={`Open #${pr.number} on GitHub`}
        className={cn('group -mx-2 flex min-w-0 gap-2 rounded-md px-2 text-[13px] text-ink no-underline hover:bg-hover', side ? 'items-start py-1.5' : 'h-8 items-center')}>
        <span className={cn('flex shrink-0', kind.tone, side && 'pt-0.5')}><I icon={kind.icon} size={15} /></span>
        {side
          ? <span className="flex min-w-0 flex-col gap-0.5"><span className="line-clamp-2">{pr.title ?? `${pr.repo}#${pr.number}`}</span><span className="text-[12px] text-mute tabular-nums">#{pr.number} · {PR_WORD[pr.state]}</span></span>
          : <>
            <span className="min-w-0 truncate">{pr.title ?? pr.repo}</span>
            <span className="shrink-0 text-[12px] text-mute tabular-nums">#{pr.number}</span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[12px] text-mute">
              <span className={cn('inline-flex h-[18px] items-center gap-1 rounded-[5px] bg-soft px-1 text-[11.5px] text-body')}><span className={cn('flex', kind.tone)}><I icon={kind.icon} size={11} /></span>{PR_WORD[pr.state]}</span>
              <span className={cn('grid size-4 place-items-center', checks?.tone)} title={pr.state === 'open' && pr.checks ? CHECKS_WORD[pr.checks] : undefined}>{checks && <I icon={checks.icon} size={13} />}</span>
              <I icon={ArrowUpRight01Icon} size={12} className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </span>
          </>}
      </a></li>
    })}
  </ul>
}

function IssueRows({ issues, side }: { issues: TaskIssue[]; side?: boolean }) {
  return <ul className="m-0 flex list-none flex-col p-0">
    {issues.map((issue) => <li key={issue.url}><a href={issue.url} target="_blank" rel="noreferrer" title={`Open ${issue.key} in Linear`}
      className={cn('group -mx-2 flex min-w-0 gap-2 rounded-md px-2 text-[13px] text-ink no-underline hover:bg-hover', side ? 'items-start py-1.5' : 'h-8 items-center')}>
      <span className={cn('grid size-[15px] shrink-0 place-items-center', side && 'mt-0.5')}><Glyph name="linear" size={13} /></span>
      {side
        ? <span className="flex min-w-0 flex-col gap-0.5"><span className="line-clamp-2">{issue.title ?? issue.key}</span><span className="text-[12px] text-mute"><span className="font-mono text-[11.5px]">{issue.key}</span>{issue.state && ` · ${issue.state}`}</span></span>
        : <>
          <span className="shrink-0 font-mono text-[12px] text-mute">{issue.key}</span>
          {issue.title && <span className="min-w-0 truncate">{issue.title}</span>}
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[12px] text-mute">
            {issue.state && <span className="inline-flex h-[18px] items-center rounded-[5px] bg-soft px-1.5 text-[11.5px] text-body">{issue.state}</span>}
            <span className="size-4" />
            <I icon={ArrowUpRight01Icon} size={12} className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
          </span>
        </>}
    </a></li>)}
  </ul>
}

type By = TaskActivity['by']

function ByFace({ agent, by, size }: { agent: Teammate; by: By; size: number }) {
  return by.kind === 'user' ? <PersonFace name={by.name} email={by.id ?? by.name} size={size} /> : <Face agent={agent} size={size} />
}

function EventRow({ badge, agent, by, text, at }: { badge: ReactNode; agent: Teammate; by?: By; text: string; at: string }) {
  return <li className="flex min-h-10 items-center gap-2 py-1 pl-4 text-[13px]/[20px] text-mute">
    <span className="relative grid size-8 shrink-0 place-items-center rounded-full border border-hair bg-sidebar text-mute">{badge}</span>
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 pl-1">
      {by && <><ByFace agent={agent} by={by} size={16} /><span className="font-semibold text-ink">{by.name}</span></>}
      <span>{text}</span><span aria-hidden>·</span><When at={at} />
    </span>
  </li>
}

function ActivityRow({ agent, item }: { agent: Teammate; item: TaskActivity }) {
  const line = activityLine(item)
  const named = line.startsWith(`${item.by.name} `)
  const by = named ? item.by : undefined
  const text = named ? line.slice(item.by.name.length + 1) : line.charAt(0).toLowerCase() + line.slice(1)
  if (item.kind === 'pr' && item.pr) {
    const kind = PR_ICON[item.pr.event === 'opened' ? 'open' : item.pr.event]
    return <EventRow badge={<span className={cn('flex', kind.tone)}><I icon={kind.icon} size={16} /></span>} agent={agent} by={by} text={text} at={item.at} />
  }
  if (item.kind === 'issue') return <EventRow badge={<Glyph name="linear" size={14} />} agent={agent} by={by} text={text} at={item.at} />
  if (item.kind === 'state' && item.state) return <EventRow badge={<StateIcon state={item.state} size={16} />} agent={agent} by={by} text={named ? text : line} at={item.at} />
  return <li className="relative my-3 flex flex-col overflow-hidden rounded-lg border border-hair bg-card">
    <div className="flex h-10 items-center gap-2 border-b border-hair bg-sidebar px-3 text-[13px]">
      <ByFace agent={agent} by={item.by} size={20} />
      <span className="font-semibold text-ink">{item.by.name}</span>
      {item.by.kind === 'agent' && <span className="rounded-full border border-hair px-1.5 text-[11px]/[16px] text-mute">Agent</span>}
      <span className="text-mute">commented <When at={item.at} /></span>
    </div>
    <div className="msg-t px-4 py-3 text-[14px]/[1.6]"><Markdown remarkPlugins={[remarkGfm]} components={{ a: NoteLink }}>{item.text ?? ''}</Markdown></div>
  </li>
}

function When({ at }: { at: string }) {
  return <time dateTime={at} title={exactly(at)}>{when(at)}</time>
}

function NoteLink({ href, children }: { href?: string; children?: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>
}

function NoteBox({ taskId }: { taskId: string }) {
  const add = useAddNote(taskId)
  const [text, setText] = useState('')
  const ready = noteText(text)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) add.mutate(ready, { onSuccess: () => setText(''), onError: toastError })
  }
  return <form className="relative mt-3 flex flex-col rounded-lg border border-hair bg-card p-3 focus-within:border-mid" onSubmit={submit}>
    <Textarea name="note" aria-label="Note" rows={2} value={text} onChange={(event) => setText(event.target.value)} placeholder="Leave a note…" className="min-h-0 resize-none border-0 bg-transparent p-0 text-[14px]/[1.5] shadow-none focus-visible:ring-0" />
    <Button type="submit" variant="send" aria-label="Add note" title="Add note" disabled={!ready || add.isPending} className="mt-1 size-7 self-end rounded-full"><I icon={ArrowUp02Icon} size={15} /></Button>
  </form>
}

export function TaskCards({ data, onOpen }: { data: unknown; onOpen: (taskId: string) => void }) {
  const items = cardItems(data)
  if (!items.length) return null
  return <div className="flex w-[360px] max-w-full flex-col rounded-xl border border-hair bg-card p-1">
    {items.map((item) => <Button key={item.id} type="button" variant="bare" onClick={() => onOpen(item.id)} className="flex h-auto items-center gap-2.5 rounded-lg py-1.5 pr-2 pl-1.5 text-left text-ink transition-colors hover:bg-tint">
      <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-soft"><StateIcon state={item.state} size={16} /></span>
      <span className="flex min-w-0 flex-1 flex-col leading-[1.35]">
        <b className="truncate text-[13.5px] font-medium">{item.title}</b>
        <span className="truncate text-[12px] text-mute">{cardLine(item)}</span>
      </span>
      <I icon={ArrowRight01Icon} size={15} className="shrink-0 text-mute-2" />
    </Button>)}
  </div>
}
