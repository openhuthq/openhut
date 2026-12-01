import type { ReactNode } from 'react'
import { ArrowRight01Icon, Cancel01Icon, KanbanIcon, Search01Icon, Tick02Icon, UserIcon } from '@hugeicons/core-free-icons'
import type { Task } from '@openhut/common/tasks.ts'
import { AgentFaces, Face } from '@/components/agent-face'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuEmpty, DropdownMenuFilter, DropdownMenuInput, DropdownMenuList, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ErrorNote } from '@/components/error-note'
import { I, ICON_BUTTON, PICKED } from '@/components/kit'
import { ago } from '@/lib/format'
import { useAgents } from '@/lib/queries/agents'
import { navigate, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import { useBoardTasks, useTask } from '@/features/tasks/api'
import { Detail } from '@/features/tasks/components'
import { BOARD_LABEL, BOARD_STATES, filterBoard, filterSearch, readFilter, teammateOf, toggled, type BoardFilter, type Column, type Teammate } from '@/features/tasks/model'

export function TasksBoard() {
  const agents = useAgents().data ?? []
  const tasks = useBoardTasks()
  const filter = readFilter(useSearch())
  const setFilter = (next: BoardFilter) => navigate(`/tasks${filterSearch(next)}`, true)
  const usable = new Map(agents.map((agent) => [agent.id, agent]))
  const byId = new Map<string, Teammate>([...(tasks.data ?? []).map((task) => [task.agentId, teammateOf({ task, agents: usable })] as const), ...usable])
  const columns = filterBoard({ tasks: tasks.data ?? [], filter })
  const on = filter.status.length > 0 || filter.agent.length > 0
  return <section aria-label="Tasks" className="flex min-w-0 flex-1 flex-col bg-card">
    <header className="flex h-[44px] shrink-0 items-center gap-2 border-b-[0.5px] border-hair pr-3 pl-5">
      <span className="flex text-mute"><I icon={KanbanIcon} size={16} /></span>
      <h1 className="m-0 text-[14px] font-medium text-ink">Tasks</h1>
      <span className="ml-auto flex min-w-0 items-center gap-1.5">
        {filter.status.length > 0 && <Chip icon={<BoardIcon state="todo" size={13} />} field="Status" values={filter.status.map((state) => ({ id: state, name: BOARD_LABEL[state] ?? state, mark: <BoardIcon state={state} size={13} /> }))} many="statuses" onRemove={() => setFilter({ ...filter, status: [] })} />}
        {filter.agent.length > 0 && <Chip icon={<I icon={UserIcon} size={13} />} field="Agent" values={filter.agent.flatMap((id) => { const agent = byId.get(id); return agent ? [{ id, name: agent.name, mark: <Face agent={agent} size={14} /> }] : [] })} many="agents" onRemove={() => setFilter({ ...filter, agent: [] })} />}
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Filter" title="Filter" className={cn(ICON_BUTTON, 'size-7 rounded-md data-popup-open:bg-picked', on && PICKED)}><svg aria-hidden viewBox="0 0 16 16" width={15} height={15} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 4.5h11M4.75 8h6.5M7 11.5h2" /></svg></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[200px]">
            <FilterSub label="Status" icon={<BoardIcon state="todo" size={14} />} count={filter.status.length}>
              {BOARD_STATES.map((state) => <Check key={state} label={BOARD_LABEL[state] ?? state} checked={filter.status.includes(state)} onChange={() => setFilter({ ...filter, status: toggled({ list: filter.status, value: state }) })}><BoardIcon state={state} size={14} /></Check>)}
            </FilterSub>
            <FilterSub label="Agent" icon={<I icon={UserIcon} size={14} />} count={filter.agent.length}>
              {[...byId.values()].sort((a, b) => a.name.localeCompare(b.name)).map((agent) => <Check key={agent.id} label={agent.name} checked={filter.agent.includes(agent.id)} onChange={() => setFilter({ ...filter, agent: toggled({ list: filter.agent, value: agent.id }) })}><Face agent={agent} size={18} /></Check>)}
            </FilterSub>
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

function FilterSub({ label, icon, count, children }: { label: string; icon: ReactNode; count: number; children: ReactNode }) {
  return <DropdownMenuFilter><DropdownMenuSub>
    <DropdownMenuSubTrigger className="text-[13px] text-ink">
      <span className="grid w-4 place-items-center text-mute">{icon}</span>
      <span className="min-w-0 flex-1">{label}</span>
      {count > 0 && <span className="text-[12px] text-mute tabular-nums">{count}</span>}
      <I icon={ArrowRight01Icon} size={14} />
    </DropdownMenuSubTrigger>
    <DropdownMenuContent side="right" align="start" sideOffset={6} className="flex max-h-(--available-height) w-[240px] flex-col overflow-hidden">
      <div className="relative mx-0.5 mt-0.5 mb-1 shrink-0">
        <I icon={Search01Icon} size={14} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-mute" />
        <DropdownMenuInput placeholder={`Filter by ${label.toLowerCase()}…`} aria-label={`Filter by ${label.toLowerCase()}`} className="h-[30px] w-full rounded-lg border-0 bg-soft pr-2.5 pl-7 text-[13px] text-ink outline-none" />
      </div>
      <DropdownMenuList className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</DropdownMenuList>
      <DropdownMenuEmpty className="px-2 py-3 text-[13px] text-mute">Nothing matches.</DropdownMenuEmpty>
    </DropdownMenuContent>
  </DropdownMenuSub></DropdownMenuFilter>
}

function Check({ label, checked, onChange, children }: { label: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return <DropdownMenuCheckboxItem label={label} checked={checked} onCheckedChange={onChange} className="text-[13px] text-ink">
    <span className={cn('grid size-3.5 shrink-0 place-items-center rounded-[4px] border border-mid', checked && 'border-ink bg-ink text-card')}>{checked && <I icon={Tick02Icon} size={11} className="text-card" />}</span>
    <span className="grid w-[18px] shrink-0 place-items-center">{children}</span>
    <span className="min-w-0 flex-1 truncate">{label}</span>
  </DropdownMenuCheckboxItem>
}

function Chip({ icon, field, values, many, onRemove }: { icon: ReactNode; field: string; values: { id: string; name: string; mark: ReactNode }[]; many: string; onRemove: () => void }) {
  return <span className="flex h-7 min-w-0 items-center divide-x-[0.5px] divide-hair rounded-md border-[0.5px] border-hair text-[12.5px]">
    <span className="flex h-full shrink-0 items-center gap-1.5 px-2 text-body"><span className="flex text-mute">{icon}</span>{field}</span>
    <span className="flex h-full shrink-0 items-center px-2 text-mute">{values.length > 1 ? 'is any of' : 'is'}</span>
    <span className="flex h-full min-w-0 items-center gap-1.5 px-2 text-ink">
      <span className="flex shrink-0 items-center gap-0.5">{values.slice(0, 3).map((value) => <span key={value.id} className="flex">{value.mark}</span>)}</span>
      <span className="truncate">{values.length > 2 ? `${values.length} ${many}` : values.map((value) => value.name).join(', ')}</span>
    </span>
    <Button type="button" variant="bare" aria-label={`Remove ${field.toLowerCase()} filter`} title="Remove filter" onClick={onRemove} className="grid h-full w-7 shrink-0 place-items-center rounded-none rounded-r-md text-mute hover:bg-hover hover:text-ink"><I icon={Cancel01Icon} size={12} /></Button>
  </span>
}

function Lane({ column, byId }: { column: Column; byId: Map<string, Teammate> }) {
  return <section aria-label={column.label} className="flex w-[312px] shrink-0 flex-col rounded-md bg-sidebar">
    <h2 className="m-0 flex h-11 shrink-0 items-center gap-2 px-3.5 text-[13px] font-medium text-ink">
      <BoardIcon state={column.state} size={14} />{column.label}<span className={cn('font-normal tabular-nums', column.state === 'blocked' && column.tasks.length ? 'font-medium text-wait' : 'text-mute')}>{column.tasks.length}</span>
      
    </h2>
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
      {column.tasks.map((task) => <Card key={task.id} task={task} agent={byId.get(task.agentId)!} />)}
    </div>
  </section>
}

function Card({ task, agent }: { task: Task; agent: Teammate }) {
  return <a href={`/tasks/${encodeURIComponent(task.id)}`}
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

// A task opened from the board: a full page whose top bar is the board's own header, so "Tasks" leads back.
export function TaskPage({ taskId }: { taskId: string }) {
  const task = useTask(taskId)
  const usable = useAgents().data?.find((each) => each.id === task.data?.agentId)
  const agent = task.data && (usable ?? teammateOf({ task: task.data, agents: new Map() }))
  return <section aria-label="Issue" className="flex min-w-0 flex-1 flex-col bg-card">
    <header className="flex h-[44px] shrink-0 items-center gap-2 border-b-[0.5px] border-hair pr-3 pl-5">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[14px]">
        <a href="/tasks" className="flex shrink-0 items-center gap-2 font-medium text-ink no-underline hover:text-body"><span className="flex text-mute"><I icon={KanbanIcon} size={16} /></span>Tasks</a>
        <span aria-hidden className="text-mute-2">/</span>
        <span className="min-w-0 truncate text-body">{task.data?.title}</span>
      </nav>
    </header>
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
      <ErrorNote message={task.error?.message} />
      {task.data && agent && <Detail agent={agent} task={task.data} wide notes={!!usable} />}
    </div>
  </section>
}
