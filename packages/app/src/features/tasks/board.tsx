import { useState } from 'react'
import { KanbanIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Task } from '@openhut/common/tasks.ts'
import { AgentFaces, Face } from '@/components/agent-face'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ErrorNote } from '@/components/error-note'
import { I, ICON_BUTTON, PICKED } from '@/components/kit'
import { ago } from '@/lib/format'
import { useAgents } from '@/lib/queries/agents'
import { cn } from '@/lib/utils'
import { useBoardTasks, useTask } from '@/features/tasks/api'
import { Detail } from '@/features/tasks/components'
import { boardColumns, type Column } from '@/features/tasks/model'

export function IssuesBoard() {
  const agents = useAgents().data ?? []
  const tasks = useBoardTasks()
  const [only, setOnly] = useState<string | undefined>(undefined)
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const visible = (tasks.data ?? []).filter((task) => byId.has(task.agentId) && (!only || task.agentId === only))
  const columns = boardColumns({ tasks: visible })
  return <section aria-label="Issues" className="flex min-w-0 flex-1 flex-col bg-card">
    <header className="flex h-[44px] shrink-0 items-center gap-2 border-b-[0.5px] border-hair pr-3 pl-5">
      <span className="flex text-mute"><I icon={KanbanIcon} size={16} /></span>
      <h1 className="m-0 text-[14px] font-medium text-ink">Issues</h1>
      <span className="ml-auto flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Filter by agent" title="Filter by agent" className={cn(ICON_BUTTON, 'size-7 rounded-md', only && PICKED)}><svg aria-hidden viewBox="0 0 16 16" width={15} height={15} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 4.5h11M4.75 8h6.5M7 11.5h2" /></svg></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {[undefined, ...agents].map((agent) => <DropdownMenuItem key={agent?.id ?? 'all'} onClick={() => setOnly(agent?.id)} className="gap-2">
              {agent ? <Face agent={agent} size={20} /> : <span className="size-5" />}{agent?.name ?? 'All agents'}
              {only === agent?.id && <span className="ml-auto flex text-mute"><I icon={Tick02Icon} size={14} /></span>}
            </DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </header>
    <ErrorNote message={tasks.error?.message} />
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-5 pt-4 pb-5">
      {columns.map((column) => <Lane key={column.state} column={column} byId={byId} />)}
    </div>
  </section>
}

function Lane({ column, byId }: { column: Column; byId: Map<string, Agent> }) {
  return <section aria-label={column.label} className="flex w-[312px] shrink-0 flex-col rounded-md bg-sidebar">
    <h2 className="m-0 flex h-11 shrink-0 items-center gap-2 px-3.5 text-[13px] font-medium text-ink">
      <BoardIcon state={column.state} size={14} />{column.label}<span className={cn('font-normal tabular-nums', column.state === 'blocked' && column.tasks.length ? 'font-medium text-wait' : 'text-mute')}>{column.tasks.length}</span>
      
    </h2>
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
      {column.tasks.map((task) => <Card key={task.id} task={task} agent={byId.get(task.agentId)!} />)}
    </div>
  </section>
}

function Card({ task, agent }: { task: Task; agent: Agent }) {
  return <a href={`/issues/${encodeURIComponent(task.id)}`}
    className="flex shrink-0 flex-col gap-2 rounded bg-card px-3.5 pt-3 pb-3.5 no-underline outline-offset-[-2px] shadow-[0_1px_2px_oklch(0%_0_0/.07)] transition-colors dark:shadow-none hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_3%)] dark:bg-[color-mix(in_oklch,var(--sidebar),var(--ink)_5%)] dark:hover:bg-[color-mix(in_oklch,var(--sidebar),var(--ink)_8%)]">
    <span className="flex h-6 min-w-0 items-center gap-1.5 text-[13.5px]">
      <AgentFaces agents={[agent]} size={32} className="-m-1" />
      <span className="ml-1 truncate font-medium text-body">{agent.name}</span>
      <time dateTime={task.updatedAt} className="shrink-0 text-mute tabular-nums">· {ago(task.updatedAt)}</time>
      <span className="ml-auto flex shrink-0 items-center gap-2 pl-3">
        <BoardIcon state={task.state} size={15} />
      </span>
    </span>
    <span className="line-clamp-2 min-h-10 text-[14px]/[20px] text-ink">{task.title}</span>
  </a>
}

// Linear-style filled status marks, as on the board design; the task list keeps its own icons.
const BOARD_TONE: Partial<Record<Task['state'], string>> = {
  blocked: 'text-[color-mix(in_oklch,var(--hue-red),var(--hue-amber))]', todo: 'text-mute', doing: 'text-hue-amber', review: 'text-hue-green', done: 'text-hue-violet',
}

function BoardIcon({ state, size }: { state: Task['state']; size: number }) {
  return <svg aria-hidden viewBox="0 0 14 14" width={size} height={size} className={cn('shrink-0', BOARD_TONE[state])}>
    {state === 'blocked' || state === 'done' ? <circle cx="7" cy="7" r="7" fill="currentColor" /> : <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />}
    {state === 'blocked' && <><rect x="6.25" y="3.25" width="1.5" height="4.75" rx=".75" fill="var(--card)" /><circle cx="7" cy="10.1" r=".9" fill="var(--card)" /></>}
    {state === 'done' && <path d="M4.3 7.2 6.1 9l3.6-3.8" fill="none" stroke="var(--card)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
    {state === 'doing' && <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />}
    {state === 'review' && <path d="M7 7V3.5a3.5 3.5 0 1 1-3.5 3.5z" fill="currentColor" />}
  </svg>
}

// An issue opened from the board: a full page whose top bar is the board's own header, so "Issues" leads back.
export function IssuePage({ taskId }: { taskId: string }) {
  const task = useTask(taskId)
  const agent = useAgents().data?.find((each) => each.id === task.data?.agentId)
  return <section aria-label="Issue" className="flex min-w-0 flex-1 flex-col bg-card">
    <header className="flex h-[44px] shrink-0 items-center gap-2 border-b-[0.5px] border-hair pr-3 pl-5">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[14px]">
        <a href="/issues" className="flex shrink-0 items-center gap-2 font-medium text-ink no-underline hover:text-body"><span className="flex text-mute"><I icon={KanbanIcon} size={16} /></span>Issues</a>
        <span aria-hidden className="text-mute-2">/</span>
        <span className="min-w-0 truncate text-body">{task.data?.title}</span>
      </nav>
    </header>
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
      <ErrorNote message={task.error?.message} />
      {task.data && agent && <Detail agent={agent} task={task.data} wide />}
    </div>
  </section>
}
