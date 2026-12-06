import type { ReactNode } from 'react'
import { useResizable } from '@/components/resize-handle'
import { ArrowExpand01Icon, ArrowShrink01Icon, Cancel01Icon, ComputerIcon, Message01Icon, PlusSignIcon, TaskDone01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Task } from '@openhut/common/tasks.ts'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { Face } from '@/components/agent-face'
import { Dot, HOVER, I, PICKED } from '@/components/kit'
import { agentState } from '@/components/status-badge'
import { StatusMark, type Mark } from '@/components/status-mark'
import { agentPath, threadRoute } from '@/config/paths'
import { useThreads } from '@/features/threads/api/threads'
import { ThreadFaces, useRows } from '@/features/threads/components/thread-list'
import { useAgents } from '@/lib/queries/agents'
import { repliedAt, shownTitle, sideThreads, unread, type Row } from '@/features/threads/sidebar'
import { OPEN_STATES, TASK_MARK } from '@/features/tasks/model'
import { Detail } from '@/features/tasks/components'
import { useTask } from '@/features/tasks/api'
import { ErrorNote } from '@/components/error-note'
import { memberOf } from '@/lib/places'
import { ago } from '@/lib/format'
import { navigate, open } from '@/lib/router'
import { cn } from '@/lib/utils'

const ROW = cn('flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] font-normal text-ink no-underline', HOVER)
const FIRST: Record<string, number> = { blocked: 0, review: 1, doing: 2, todo: 3 }

export function AgentPanel({ agent, threadId, tasks, computer, tabs, tab, wide, onWide, onTab, onCloseTab, onTasks, onTask }: {
  agent: Agent; threadId: string; tasks: Task[] | undefined; computer?: ReactNode; tabs: string[]; tab: string; wide: boolean; onWide: () => void; onTab: (key: string) => void; onCloseTab: (key: string) => void
  onTasks: () => void; onTask: (id: string) => void
}) {
  const titleOf = (key: string) => ({ threads: 'Threads', tasks: 'Tasks', computer: 'Computer' } as Record<string, string>)[key] ?? tasks?.find((task) => `task:${task.id}` === key)?.title ?? 'Task'
  const markOfTab = (key: string) => tasks?.find((task) => `task:${task.id}` === key)?.state
  const taskId = tab.startsWith('task:') ? tab.slice(5) : undefined
  const size = useResizable({ key: 'openhut.agentPanelWidth', label: 'Resize panel', min: 320, room: 480, edge: 'left' })
  const sized = !wide && size.sized
  return <aside aria-label={agent.name} style={size.style} className={cn(FLOAT, 'relative [view-transition-name:agent-panel]', wide && 'min-w-0 flex-1', sized && 'w-(--resized)', !wide && !sized && 'w-[clamp(380px,40vw,640px)]')}>
    {!wide && size.handle}
    <div role="tablist" aria-label="Panel" className="flex h-12 shrink-0 items-center gap-1 border-b-[0.5px] border-hair pr-2 pl-2">
      <span className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {tabs.map((key) => {
          const state = markOfTab(key)
          return <TabButton key={key} picked={tab === key} onClick={() => onTab(key)} onClose={() => onCloseTab(key)} label={titleOf(key)}>
            {key === 'threads' && <I icon={Message01Icon} size={14} className="text-mute" />}
            {key === 'tasks' && <I icon={TaskDone01Icon} size={14} className="text-mute" />}
            {key === 'computer' && <I icon={ComputerIcon} size={14} className="text-mute" />}
            {state && <StatusMark mark={TASK_MARK[state]} size={14} />}
          </TabButton>
        })}
      </span>
      <Button type="button" variant="bare" aria-label={wide ? 'Shrink panel' : 'Expand panel'} title={wide ? 'Shrink' : 'Expand'} onClick={onWide} className={cn('grid size-8 shrink-0 place-items-center rounded-lg p-0 text-mute hover:text-ink', HOVER)}><I icon={wide ? ArrowShrink01Icon : ArrowExpand01Icon} size={15} /></Button>
    </div>
    {tab === 'threads' && <Threads agent={agent} threadId={threadId} />}
    {tab === 'tasks' && <Tasks tasks={tasks} onTasks={onTasks} onTask={onTask} />}
    {taskId && <TaskBody key={taskId} agent={agent} taskId={taskId} wide={wide} />}
    {computer && <div hidden={tab !== 'computer'} className="flex min-h-0 flex-1 flex-col p-3">
      {computer}
    </div>}
  </aside>
}

function TabButton({ picked, label, onClick, onClose, children }: { picked: boolean; label: string; onClick: () => void; onClose: () => void; children: ReactNode }) {
  return <span role="tab" aria-selected={picked} className={cn('group/tab flex h-8 max-w-[180px] shrink-0 items-center gap-1.5 rounded-lg pr-1 pl-2 text-[13px]', picked ? 'bg-soft text-ink' : 'text-mute hover:bg-hover hover:text-ink')}>
    <Button type="button" variant="bare" onClick={onClick} className="flex h-auto min-w-0 items-center gap-1.5 p-0 font-normal text-inherit">{children}<span className="truncate">{label}</span></Button>
    <Button type="button" variant="bare" aria-label={`Close ${label}`} onClick={onClose} className="grid size-5 shrink-0 place-items-center rounded p-0 text-mute opacity-0 group-hover/tab:opacity-100 group-aria-selected/tab:opacity-100 hover:text-ink"><I icon={Cancel01Icon} size={12} /></Button>
  </span>
}

export function Overview({ agent, threadId, tasks, browsing, onThreads, onTasks, onTask, onBrowser }: { agent: Agent; threadId: string; tasks: Task[] | undefined; browsing: boolean; onThreads: () => void; onTasks: () => void; onTask: (id: string) => void; onBrowser?: () => void }) {
  const all = sideThreads((useThreads().data ?? []).filter((thread) => thread.id !== agent.id && memberOf({ thread, agentId: agent.id })))
  const rows = useRows([...all].sort((one, other) => Date.parse(repliedAt(other)) - Date.parse(repliedAt(one))))
  const shown = rows.slice(0, 3)
  const active = shown.some((row) => row.thread.id === threadId) ? shown : [...rows.filter((row) => row.thread.id === threadId), ...shown].slice(0, 3)
  const openTasks = (tasks ?? []).filter((task) => OPEN_STATES.includes(task.state)).sort((one, other) => FIRST[one.state] - FIRST[other.state])
  return <div className="flex flex-col gap-3 pt-1">
    <Section title="Threads" onMore={onThreads}>
      <a href={threadRoute({ agentId: agent.id, threadId: agent.id })} aria-current={threadId === agent.id ? 'page' : undefined} className={cn(ROW, threadId === agent.id && PICKED)}>
        <span className="grid size-4 shrink-0 place-items-center text-mute"><I icon={Message01Icon} size={15} /></span><span className="min-w-0 flex-1 truncate">Main chat</span>
      </a>
      {active.map((row) => <ThreadLine key={row.thread.id} row={row} active={row.thread.id === threadId} />)}
    </Section>
    <Section title="Tasks" onMore={onTasks}>
      {openTasks.length === 0 && <span className="px-2.5 py-1.5 text-[13px] text-mute">No open tasks</span>}
      {openTasks.slice(0, 2).map((task) => <Button key={task.id} type="button" variant="bare" onClick={() => onTask(task.id)} className={cn(ROW, 'justify-start')}>
        <StatusMark mark={TASK_MARK[task.state]} /><span className="min-w-0 flex-1 truncate">{task.title}</span><span className="shrink-0 text-[12.5px] text-mute-2 tabular-nums">{ago(task.updatedAt)}</span>
      </Button>)}
    </Section>
    {onBrowser && <Button type="button" variant="bare" onClick={onBrowser} className="flex h-[52px] w-full items-center justify-start gap-3 rounded-xl border-[0.5px] border-hair bg-card pr-2 pl-2.5 text-left font-normal hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px]/[20px] text-ink">Computer</span>
        <span className="truncate text-[13px]/[18px] text-mute">{browsing ? 'Browsing the web' : 'Asleep'}</span>
      </span>
      <span className="grid h-9 w-14 shrink-0 place-items-center rounded-lg bg-soft">
        <span className={cn('flex', !browsing && 'opacity-50 grayscale')}><Face agent={agent} size={24} snug /></span>
      </span>
    </Button>}
  </div>
}

function Threads({ agent, threadId }: { agent: Agent; threadId: string }) {
  const all = sideThreads((useThreads().data ?? []).filter((thread) => thread.id !== agent.id && memberOf({ thread, agentId: agent.id })))
  const rows = useRows([...all].sort((one, other) => Date.parse(repliedAt(other)) - Date.parse(repliedAt(one))))
  return <Scroll>
    <a href={threadRoute({ agentId: agent.id, threadId: agent.id })} aria-current={threadId === agent.id ? 'page' : undefined} className={cn(ROW, threadId === agent.id && PICKED)}>
      <span className="grid size-4 shrink-0 place-items-center text-mute"><I icon={Message01Icon} size={15} /></span><span className="min-w-0 flex-1 truncate">Main chat</span>
    </a>
    {rows.map((row) => <ThreadLine key={row.thread.id} row={row} active={row.thread.id === threadId} />)}
    <Button type="button" variant="bare" onClick={() => navigate(`${agentPath({ agentId: agent.id })}?new`)} className={cn(ROW, 'justify-start', threadId === 'new' ? PICKED : 'text-mute')}>
      <span className="grid size-4 shrink-0 place-items-center"><I icon={PlusSignIcon} size={14} /></span>New thread
    </Button>
  </Scroll>
}

function Tasks({ tasks, onTasks, onTask }: { tasks: Task[] | undefined; onTasks: () => void; onTask: (id: string) => void }) {
  const openTasks = (tasks ?? []).filter((task) => OPEN_STATES.includes(task.state)).sort((one, other) => FIRST[one.state] - FIRST[other.state])
  return <Scroll>
    {openTasks.length === 0 && <p className="m-0 px-2.5 py-2 text-[13px] text-mute">No open tasks.</p>}
    {openTasks.map((task) => <Button key={task.id} type="button" variant="bare" onClick={() => onTask(task.id)} className={cn(ROW, 'justify-start')}>
      <StatusMark mark={TASK_MARK[task.state]} /><span className="min-w-0 flex-1 truncate">{task.title}</span><span className="shrink-0 text-[12.5px] text-mute-2 tabular-nums">{ago(task.updatedAt)}</span>
    </Button>)}
    <Button type="button" variant="bare" onClick={onTasks} className={cn(ROW, 'justify-start text-mute')}>All tasks</Button>
  </Scroll>
}

function Scroll({ children }: { children: ReactNode }) {
  return <div className="no-scrollbar mx-auto flex min-h-0 w-full max-w-[720px] flex-1 flex-col gap-0.5 overflow-y-auto px-3 pt-3 pb-4">{children}</div>
}

const FLOAT = 'flex shrink-0 flex-col overflow-hidden border-l border-hair bg-canvas'

function TaskBody({ agent, taskId, wide }: { agent: Agent; taskId: string; wide: boolean }) {
  const task = useTask(taskId)
  return <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
    <ErrorNote message={task.error?.message} />
    {task.data && <Detail agent={agent} task={task.data} wide={wide} />}
  </div>
}


function Section({ title, onMore, children }: { title?: string; onMore?: () => void; children: ReactNode }) {
  return <section aria-label={title} className="flex flex-col gap-1">
    {title && <div className="flex h-7 items-center px-2.5">
      <h3 className="m-0 text-[12px]/[16px] font-medium text-mute">{title}</h3>
      {onMore && <Button type="button" variant="bare" onClick={onMore} className="ml-auto h-6 px-1.5 text-[12px] font-normal text-mute hover:text-ink">See all</Button>}
    </div>}
    {children}
  </section>
}

function ThreadLine({ row, active }: { row: Row; active: boolean }) {
  const { thread } = row
  return <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-current={active ? 'page' : undefined} className={cn(ROW, active && cn(PICKED, 'font-medium'))}>
    <StatusMark mark={markOf(row)} />
    <span className="min-w-0 flex-1 truncate">{shownTitle(thread.title)}</span>
    <span className="shrink-0 text-[12.5px] font-normal text-mute-2 tabular-nums">{ago(thread.updatedAt)}</span>
  </a>
}

function markOf({ thread, status }: Row): Mark | null {
  if (status === 'needs' || status === 'working' || status === 'failed') return status
  return unread(thread) ? 'unread' : null
}

export function SpacePanel({ thread }: { thread: { title: string; members: string[] } }) {
  const name = shownTitle(thread.title)
  const all = useAgents().data ?? []
  const agents = thread.members.flatMap((id) => all.find((agent) => agent.id === id) ?? [])
  return <aside aria-label={name} className={cn(FLOAT, 'w-[340px]')}>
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
  </aside>
}

