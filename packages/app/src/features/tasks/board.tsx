import { useState } from 'react'
import { CheckmarkCircle02Icon, KanbanIcon, PreferenceHorizontalIcon, Search01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Task } from '@openhut/common/tasks.ts'
import { Face } from '@/components/agent-face'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { ErrorNote } from '@/components/error-note'
import { I, ICON_BUTTON, PICKED } from '@/components/kit'
import { agentPath } from '@/config/paths'
import { ago } from '@/lib/format'
import { useAgents } from '@/lib/queries/agents'
import { cn } from '@/lib/utils'
import { useBoardTasks } from '@/features/tasks/api'
import { boardColumns, type Column } from '@/features/tasks/model'

export function IssuesBoard() {
  const agents = useAgents().data ?? []
  const tasks = useBoardTasks()
  const [query, setQuery] = useState<string | undefined>(undefined)
  const [only, setOnly] = useState<string | undefined>(undefined)
  const [showEmpty, setShowEmpty] = useState(false)
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const needle = query?.trim().toLowerCase() ?? ''
  const visible = (tasks.data ?? []).filter((task) => byId.has(task.agentId) && (!only || task.agentId === only) && (!needle || `${task.title} ${byId.get(task.agentId)!.name}`.toLowerCase().includes(needle)))
  const columns = boardColumns({ tasks: visible })
  const shown = showEmpty ? columns.all : columns.shown
  const hidden = showEmpty ? [] : columns.hidden
  const count = (state: Task['state']) => visible.filter((task) => task.state === state).length
  return <section aria-label="Issues" className="flex min-w-0 flex-1 flex-col bg-card">
    <header className="flex h-[44px] shrink-0 items-center gap-2 border-b-[0.5px] border-hair pr-3 pl-5">
      <span className="flex text-mute"><I icon={KanbanIcon} size={16} /></span>
      <h1 className="m-0 text-[14px] font-medium text-ink">Issues</h1>
      <span className="ml-auto flex items-center gap-1">
        {query !== undefined && <Input autoFocus type="search" aria-label="Search issues" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setQuery(undefined)}
          className="h-7 w-[200px] rounded-md border-0 bg-soft px-2.5 text-[13px]" />}
        <Button type="button" variant="bare" aria-label="Search" aria-pressed={query !== undefined} onClick={() => setQuery(query === undefined ? '' : undefined)} className={cn(ICON_BUTTON, 'size-7 rounded-md', query !== undefined && PICKED)}><I icon={Search01Icon} size={15} /></Button>
      </span>
    </header>
    <div className="flex h-14 shrink-0 items-center gap-2.5 px-5 text-[13px] text-body">
      <Faces agents={agents} size={36} />
      {tasks.data && <span className="truncate">{[`${agents.length} ${agents.length === 1 ? 'agent' : 'agents'}`, `${count('doing')} working`, `${count('review')} waiting on review`, `${count('blocked')} need you`].join(' · ')}</span>}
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
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Display options" title="Display options" className={cn(ICON_BUTTON, 'size-7 rounded-md', showEmpty && PICKED)}><I icon={PreferenceHorizontalIcon} size={15} /></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setShowEmpty(!showEmpty)}>{showEmpty ? 'Fold empty columns' : 'Show empty columns'}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
    <ErrorNote message={tasks.error?.message} />
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-5 pb-5">
      {shown.map((column) => <Lane key={column.state} column={column} byId={byId} />)}
      {tasks.data && hidden.length > 0 && <div className="flex w-[240px] shrink-0 flex-col gap-2">
        <h2 className="m-0 flex h-10 items-center px-1 text-[13px] font-medium text-mute">Hidden columns</h2>
        {hidden.map((column) => <div key={column.state} className="flex h-10 items-center gap-2.5 rounded-lg bg-hover px-3 text-[13px] text-ink">
          <BoardIcon state={column.state} size={14} />{column.label}<span className="ml-auto text-mute tabular-nums">0</span>
        </div>)}
      </div>}
    </div>
  </section>
}

function Lane({ column, byId }: { column: Column; byId: Map<string, Agent> }) {
  const working = [...new Set(column.tasks.map((task) => task.agentId))].map((id) => byId.get(id)!)
  return <section aria-label={column.label} className="flex max-w-[360px] min-w-[240px] flex-1 flex-col rounded-xl bg-[color-mix(in_oklch,var(--card),var(--ink)_2%)]">
    <h2 className="m-0 flex h-11 shrink-0 items-center gap-2 px-3.5 text-[13px] font-medium text-ink">
      <BoardIcon state={column.state} size={14} />{column.label}<span className="font-normal text-mute tabular-nums">{column.tasks.length}</span>
      <span className="ml-auto"><Faces agents={working} size={32} /></span>
    </h2>
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
      {column.tasks.map((task) => <Card key={task.id} task={task} agent={byId.get(task.agentId)!} />)}
      {column.state === 'blocked' && !column.tasks.length && <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-hair px-4 pt-6 pb-7 text-center">
        <span className="mb-2 flex text-hue-green"><I icon={CheckmarkCircle02Icon} size={20} /></span>
        <span className="text-[13px] font-medium text-ink">Nothing needs you right now</span>
        <span className="text-[12px] text-mute">Agents ask here when they get stuck.</span>
      </div>}
    </div>
  </section>
}

function Card({ task, agent }: { task: Task; agent: Agent }) {
  const failing = task.prs.some((pr) => pr.checks === 'failing')
  return <a href={`${agentPath({ agentId: agent.id })}?task=${encodeURIComponent(task.id)}`}
    className="flex shrink-0 flex-col gap-1.5 rounded-lg bg-[color-mix(in_oklch,var(--card),var(--ink)_6%)] px-3 pt-2.5 pb-3 no-underline ring-1 ring-hair transition-shadow hover:ring-mid">
    <span className="flex h-5 min-w-0 items-center gap-1.5 text-[13px]">
      <span className="relative flex shrink-0">
        {task.state === 'doing' && <span aria-hidden className="absolute -inset-[3px] animate-pulse rounded-full ring-[1.5px] ring-hue-amber/70" />}
        <Face agent={agent} size={28} className="-m-1" />
      </span>
      <span className="ml-1 truncate font-medium text-body">{agent.name}</span>
      <time dateTime={task.updatedAt} className="shrink-0 text-mute tabular-nums">· {ago(task.updatedAt)}</time>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {failing && <span className="flex items-center gap-1.5 text-[12px] text-hue-red"><i aria-hidden className="size-1.5 rounded-full bg-hue-red" />Checks failing</span>}
        <BoardIcon state={task.state} size={14} />
      </span>
    </span>
    <span className="line-clamp-2 text-[13px]/[18px] text-ink">{task.title}</span>
  </a>
}

function Faces({ agents, size }: { agents: Agent[]; size: number }) {
  return <span className="flex shrink-0 -space-x-3">
    {agents.slice(0, 6).map((agent) => <span key={agent.id} title={agent.name} className="-my-1.5 flex"><Face agent={agent} size={size} label={agent.name} /></span>)}
  </span>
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
