import { useState } from 'react'
import { KanbanIcon, Search01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Task } from '@openhut/common/tasks.ts'
import { Face } from '@/components/agent-face'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorNote } from '@/components/error-note'
import { I, ICON_BUTTON, PICKED } from '@/components/kit'
import { agentPath } from '@/config/paths'
import { ago } from '@/lib/format'
import { useAgents } from '@/lib/queries/agents'
import { cn } from '@/lib/utils'
import { useBoardTasks } from '@/features/tasks/api'
import { StateIcon } from '@/features/tasks/components'
import { boardColumns, type Column } from '@/features/tasks/model'

export function IssuesBoard() {
  const agents = useAgents().data ?? []
  const tasks = useBoardTasks()
  const [query, setQuery] = useState<string | undefined>(undefined)
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const needle = query?.trim().toLowerCase() ?? ''
  const visible = (tasks.data ?? []).filter((task) => byId.has(task.agentId) && (!needle || `${task.title} ${byId.get(task.agentId)!.name}`.toLowerCase().includes(needle)))
  const { shown, hidden } = boardColumns({ tasks: visible })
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
    </div>
    <ErrorNote message={tasks.error?.message} />
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-5 pb-5">
      {shown.map((column) => <Lane key={column.state} column={column} byId={byId} />)}
      {tasks.data && hidden.length > 0 && <div className="flex w-[240px] shrink-0 flex-col gap-2">
        <h2 className="m-0 flex h-10 items-center px-1 text-[13px] font-medium text-mute">Hidden columns</h2>
        {hidden.map((column) => <div key={column.state} className="flex h-10 items-center gap-2.5 rounded-lg bg-hover px-3 text-[13px] text-ink">
          <StateIcon state={column.state} size={15} />{column.label}<span className="ml-auto text-mute tabular-nums">0</span>
        </div>)}
      </div>}
    </div>
  </section>
}

function Lane({ column, byId }: { column: Column; byId: Map<string, Agent> }) {
  const working = [...new Set(column.tasks.map((task) => task.agentId))].map((id) => byId.get(id)!)
  return <section aria-label={column.label} className="flex min-w-[240px] flex-1 flex-col rounded-xl bg-[color-mix(in_oklch,var(--card),var(--ink)_2%)]">
    <h2 className="m-0 flex h-11 shrink-0 items-center gap-2 px-3.5 text-[13px] font-medium text-ink">
      <StateIcon state={column.state} size={15} />{column.label}<span className="font-normal text-mute tabular-nums">{column.tasks.length}</span>
      <span className="ml-auto"><Faces agents={working} size={32} /></span>
    </h2>
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
      {column.tasks.map((task) => <Card key={task.id} task={task} agent={byId.get(task.agentId)!} />)}
    </div>
  </section>
}

function Card({ task, agent }: { task: Task; agent: Agent }) {
  const failing = task.prs.some((pr) => pr.checks === 'failing')
  return <a href={`${agentPath({ agentId: agent.id })}?task=${encodeURIComponent(task.id)}`}
    className="flex shrink-0 flex-col gap-1.5 rounded-lg bg-[color-mix(in_oklch,var(--card),var(--ink)_6%)] px-3 pt-2.5 pb-3 no-underline ring-1 ring-hair transition-shadow hover:ring-mid">
    <span className="flex h-5 min-w-0 items-center gap-1.5 text-[12.5px]">
      <span className="relative flex shrink-0">
        {task.state === 'doing' && <span aria-hidden className="absolute -inset-[3px] animate-pulse rounded-full ring-[1.5px] ring-hue-amber/70" />}
        <Face agent={agent} size={28} className="-m-1" />
      </span>
      <span className="ml-1 truncate font-medium text-body">{agent.name}</span>
      <time dateTime={task.updatedAt} className="shrink-0 text-mute tabular-nums">· {ago(task.updatedAt)}</time>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {failing && <span className="flex items-center gap-1.5 text-[12px] text-fail"><i aria-hidden className="size-1.5 rounded-full bg-fail" />Checks failing</span>}
        <StateIcon state={task.state} size={14} />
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
