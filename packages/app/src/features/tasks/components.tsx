import { useState, type FormEvent, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowRight01Icon, ArrowUp02Icon, ArrowUpRight01Icon, Cancel01Icon, GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestIcon, Loading02Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { SceneLoading } from '@/components/empty-art'
import { EmptyState } from '@/components/empty-state'
import { LIST_ROW, ListDialog, ListGroup, ListNote } from '@/components/list-dialog'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/kit'
import { Glyph } from '@/components/glyph'
import { StatusMark } from '@/components/status-mark'
import { Face } from '@/components/agent-face'
import { PersonFace } from '@/components/custom/person-face'
import { ago } from '@/lib/format'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { agentPath } from '@/config/paths'
import { CARD_SHELL, CardHead, type CardTone } from '@/components/chat-card'
import type { TaskState } from '@openhut/common/tasks.ts'
import { useAddNote } from '@/features/tasks/api'
import { TASK_MARK, activityLine, issueTip, cardItems, cardLine, CHECKS_WORD, groupTasks, noteText, openCount, PR_WORD, prTip, savedCollapsed, STATE_LABEL, toggleCollapsed, when, exactly, type Teammate } from '@/features/tasks/model'
import type { Task, TaskActivity, TaskDetail, TaskIssue, TaskPr, TaskPrState } from '@openhut/common/tasks.ts'

export const PR_ICON: Record<TaskPrState, { icon: IconSvgElement; tone: string }> = {
  open: { icon: GitPullRequestIcon, tone: 'text-hue-green' },
  merged: { icon: GitMergeIcon, tone: 'text-hue-violet' },
  closed: { icon: GitPullRequestClosedIcon, tone: 'text-fail' },
  gone: { icon: GitPullRequestClosedIcon, tone: 'text-mute' },
}
const CHECK_ICON = { passing: { icon: Tick02Icon, tone: 'text-hue-green' }, failing: { icon: Cancel01Icon, tone: 'text-fail' }, pending: { icon: Loading02Icon, tone: 'text-mute' } }

function Chip({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  return <span title={title} className={cn('inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[5px] bg-soft px-1 text-body', className)}>{children}</span>
}

export function TasksDialog({ agent, tasks, error, onOpen, onClose }: { agent: Agent; tasks: Task[] | undefined; error: string | undefined; onOpen: (taskId: string) => void; onClose: () => void }) {
  const [collapsed, setCollapsed] = useState(() => savedCollapsed({ agentId: agent.id, storage: () => localStorage }))
  const [showOlder, setShowOlder] = useState(false)
  const [query, setQuery] = useState('')
  const toggle = (id: string) => setCollapsed(toggleCollapsed({ agentId: agent.id, collapsed, id, storage: () => localStorage }))
  const open = tasks ? openCount(tasks) : 0
  const found = (tasks ?? []).filter((task) => task.title.toLowerCase().includes(query.trim().toLowerCase()))
  const { groups, older } = groupTasks({ tasks: found })
  const searching = !!query.trim()
  return <ListDialog label="Tasks" title={`${agent.name}\u2019s tasks`} count={open > 0 ? `${open} open` : undefined} query={query} onQuery={setQuery} onClose={onClose}>
    <ErrorNote message={error} />
    {!tasks && !error && <SceneLoading />}
    {tasks && !tasks.length && <EmptyState art="activity" title="No tasks yet" line={`${agent.name} adds tasks as it works.`} />}
    {tasks && tasks.length > 0 && !found.length && <ListNote>No tasks match.</ListNote>}
    {groups.map((group) => <ListGroup key={group.id} label={group.label} count={group.tasks.length} collapsed={!searching && collapsed.includes(group.id)} onToggle={() => toggle(group.id)}>
      {group.tasks.map((task) => <TaskRow key={task.id} task={task} onOpen={() => onOpen(task.id)} />)}
    </ListGroup>)}
    {older.length > 0 && <ListGroup label={`${older.length} older`} collapsed={!searching && !showOlder} onToggle={() => setShowOlder(!showOlder)}>
      {older.map((task) => <TaskRow key={task.id} task={task} faded onOpen={() => onOpen(task.id)} />)}
    </ListGroup>}
  </ListDialog>
}

function TaskRow({ task, faded, onOpen }: { task: Task; faded?: boolean; onOpen: () => void }) {
  const blocked = task.state === 'blocked' && task.blockedOn
  return <Button type="button" variant="bare" data-row onClick={onOpen}
    className={cn(LIST_ROW, 'justify-start', blocked && 'h-auto min-h-[52px] items-start py-2')}>
    <span className={cn('flex', blocked && 'pt-px')}><StatusMark mark={TASK_MARK[task.state]} /></span>
    <span className="grid min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-1.5"><span className={cn('truncate', faded && 'text-mute')}>{task.title}</span><Refs task={task} /></span>
      {blocked && <span className="truncate text-[12px]/[17px] text-body">{task.blockedOn}</span>}
    </span>
    <span className="ml-auto shrink-0 text-[12px] text-mute tabular-nums">{ago(task.updatedAt)}</span>
  </Button>
}

function Refs({ task }: { task: Pick<Task, 'prs' | 'issues'> }) {
  return <>{task.prs.map((pr) => <Chip key={pr.url} title={prTip(pr)} className="text-[11.5px] tabular-nums"><span className={cn('flex', PR_ICON[pr.state].tone)}><I icon={PR_ICON[pr.state].icon} size={11} /></span>#{pr.number}</Chip>)}{task.issues.map((issue) => <Chip key={issue.url} title={issueTip(issue)} className="font-mono text-[11px]"><Glyph name="linear" size={10} />{issue.key}</Chip>)}</>
}

export function Detail({ agent, task, wide, notes = true }: { agent: Teammate; task: TaskDetail; wide: boolean; notes?: boolean }) {
  const waiting = task.state === 'blocked' && task.blockedOn
  return <div className={cn('flex w-full', wide ? 'mx-auto max-w-[1040px] gap-12 px-8 pt-8 pb-8' : 'flex-col px-5 pt-4 pb-5 phone:px-4')}>
    <article className="flex min-w-0 flex-1 flex-col">
      <h1 className={cn('m-0 font-semibold text-ink', wide ? 'text-[22px]/[30px]' : 'text-[18px]/[26px]')}>{task.title}</h1>
      {!wide && <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className={PILL}><StatusMark mark={TASK_MARK[task.state]} size={14} />{STATE_LABEL[task.state]}</span>
        <a href={agentPath({ agentId: agent.id })} className={LINK_PILL}><Face agent={agent} size={16} snug />{agent.name}</a>
        {task.prs.map((pr) => <a key={pr.url} href={pr.url} target="_blank" rel="noreferrer" title={prTip(pr)} className={cn(LINK_PILL, 'tabular-nums')}><span className={cn('flex', PR_ICON[pr.state].tone)}><I icon={PR_ICON[pr.state].icon} size={13} /></span>#{pr.number}</a>)}
        {task.issues.map((issue) => <a key={issue.url} href={issue.url} target="_blank" rel="noreferrer" title={issueTip(issue)} className={cn(LINK_PILL, 'font-mono text-[12px]')}><Glyph name="linear" size={12} />{issue.key}</a>)}
      </div>}
      {waiting && <p className="m-0 mt-3 text-[13px]/[20px] text-mute">Waiting on <span className="text-ink">{task.blockedOn}</span></p>}
      {task.details && <p className="m-0 mt-3 text-[14px]/[1.6] whitespace-pre-wrap text-body">{task.details}</p>}
      <section aria-label="Activity" className="mt-6 flex flex-col">
        <h2 className="m-0 text-[13px]/[20px] font-medium text-ink">Activity</h2>
        <ol className="m-0 mt-2 flex list-none flex-col p-0">
          <EventRow badge={<Face agent={agent} size={14} snug />} agent={agent} by={{ kind: 'agent', id: agent.id, name: agent.name }} text={`added this task from ${task.origin.label}`} at={task.createdAt} />
          {task.activity.map((item) => <ActivityRow key={item.id} agent={agent} item={item} />)}
        </ol>
        {notes && <NoteBox key={task.id} taskId={task.id} />}
      </section>
    </article>
    {wide && <aside aria-label="Properties" className="flex w-[220px] shrink-0 flex-col gap-0.5 pt-1">
      <h2 className="m-0 mb-1 px-2 text-[12px]/[16px] font-medium text-mute">Properties</h2>
      <span className={SIDE_ROW}><StatusMark mark={TASK_MARK[task.state]} size={14} />{STATE_LABEL[task.state]}</span>
      <span className={SIDE_ROW}><Face agent={agent} size={16} snug />{agent.name}</span>
      {task.prs.length > 0 && <PrRows prs={task.prs} side />}
      {task.issues.length > 0 && <IssueRows issues={task.issues} side />}
    </aside>}
  </div>
}

const PILL = 'inline-flex h-7 items-center gap-1.5 rounded-md border-[0.5px] border-hair px-2 text-[12.5px] text-ink'
const LINK_PILL = cn(PILL, 'no-underline transition-colors hover:bg-hover')
const SIDE_ROW = 'flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-ink'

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
  return <li className="flex min-h-7 items-center gap-2.5 py-0.5 text-[13px]/[20px] text-mute">
    <span className="grid size-4 shrink-0 place-items-center text-mute">{badge}</span>
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      {by && <span className="font-medium text-ink">{by.name}</span>}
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
    return <EventRow badge={<span className={cn('flex', kind.tone)}><I icon={kind.icon} size={14} /></span>} agent={agent} by={by} text={text} at={item.at} />
  }
  if (item.kind === 'issue') return <EventRow badge={<Glyph name="linear" size={14} />} agent={agent} by={by} text={text} at={item.at} />
  if (item.kind === 'state' && item.state) return <EventRow badge={<StatusMark mark={TASK_MARK[item.state]} size={14} />} agent={agent} by={by} text={named ? text : line} at={item.at} />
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
  return <form className="mt-3 flex items-end gap-2 rounded-lg border-[0.5px] border-hair bg-card py-1.5 pr-1.5 pl-3 focus-within:border-mid" onSubmit={submit}>
    <Textarea name="note" aria-label="Note" rows={1} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event) }} placeholder="Leave a note…" className="field-sizing-content max-h-40 min-h-0 flex-1 resize-none border-0 bg-transparent p-0 py-1 text-[13.5px]/[20px] shadow-none focus-visible:ring-0" />
    <Button type="submit" variant="send" aria-label="Add note" title="Add note (⌘↵)" disabled={!ready || add.isPending} className="size-7 shrink-0 rounded-full"><I icon={ArrowUp02Icon} size={14} /></Button>
  </form>
}

export function TaskCards({ data, onOpen }: { data: unknown; onOpen: (taskId: string) => void }) {
  const items = cardItems(data)
  if (!items.length) return null
  return <div className="flex w-[440px] max-w-full flex-col gap-2">
    {items.map((item) => <Button key={item.id} type="button" variant="bare" onClick={() => onOpen(item.id)} className={cn(CARD_SHELL, 'text-left transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_2.5%)]')}>
      <CardHead icon={<StatusMark mark={TASK_MARK[item.state]} size={16} />} tone={TONE[item.state]} title={item.title} status={cardLine(item)} opens />
    </Button>)}
  </div>
}

const TONE: Record<TaskState, CardTone> = { blocked: 'needs', done: 'done', review: 'info', doing: 'info', todo: 'info', canceled: 'info' }
