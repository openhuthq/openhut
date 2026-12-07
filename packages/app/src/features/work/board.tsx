import type { ReactNode } from 'react'
import { ArrowRight01Icon, Cancel01Icon, KanbanIcon, Search01Icon, UserIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Face } from '@/components/agent-face'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuEmpty, DropdownMenuFilter, DropdownMenuInput, DropdownMenuList, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ErrorNote } from '@/components/error-note'
import { I, MenuCard, ICON_BUTTON, PICKED } from '@/components/kit'
import { StatusMark } from '@/components/status-mark'
import { threadRoute } from '@/config/paths'
import { ago } from '@/lib/format'
import { useAgents } from '@/lib/queries/agents'
import { navigate, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import { useWork } from '@/features/work/api'
import { STATE_LABEL, STATE_MARK, STATES, filterBoard, filterSearch, readFilter, toggled, type BoardFilter, type Column, type Work } from '@/features/work/model'

export function WorkBoard() {
  const agents = useAgents().data ?? []
  const work = useWork()
  const filter = readFilter(useSearch())
  const setFilter = (next: BoardFilter) => navigate(`/work${filterSearch(next)}`, true)
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const columns = filterBoard({ threads: work.data ?? [], filter })
  const on = filter.status.length > 0 || filter.agent.length > 0
  return <section aria-label="Work" className="flex min-w-0 flex-1 flex-col bg-canvas">
    <header className="flex h-[44px] shrink-0 items-center gap-2 border-b-[0.5px] border-hair pr-3 pl-5">
      <span className="flex text-mute"><I icon={KanbanIcon} size={16} /></span>
      <h1 className="m-0 text-[14px] font-medium text-ink">Work</h1>
      <span className="ml-auto flex min-w-0 items-center gap-1.5">
        {filter.status.length > 0 && <Chip icon={<StatusMark mark="todo" size={13} />} field="Status" values={filter.status.map((state) => ({ id: state, name: STATE_LABEL[state], mark: <StatusMark mark={STATE_MARK[state]} size={13} still /> }))} many="statuses" onRemove={() => setFilter({ ...filter, status: [] })} />}
        {filter.agent.length > 0 && <Chip icon={<I icon={UserIcon} size={13} />} field="Agent" values={filter.agent.flatMap((id) => { const agent = byId.get(id); return agent ? [{ id, name: agent.name, mark: <Face agent={agent} size={14} /> }] : [] })} many="agents" onRemove={() => setFilter({ ...filter, agent: [] })} />}
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Filter" title="Filter" className={cn(ICON_BUTTON, 'size-7 rounded-md data-popup-open:bg-picked', on && PICKED)}><svg aria-hidden viewBox="0 0 16 16" width={15} height={15} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 4.5h11M4.75 8h6.5M7 11.5h2" /></svg></DropdownMenuTrigger>
          <MenuCard label="Filter" row>
            <FilterSub label="Status" icon={<StatusMark mark="todo" size={16} />} count={filter.status.length}>
              {STATES.map((state) => <Check key={state} label={STATE_LABEL[state]} checked={filter.status.includes(state)} onChange={() => setFilter({ ...filter, status: toggled({ list: filter.status, value: state }) })}><StatusMark mark={STATE_MARK[state]} size={16} still /></Check>)}
            </FilterSub>
            <FilterSub label="Agent" icon={<I icon={UserIcon} />} count={filter.agent.length}>
              {[...byId.values()].sort((a, b) => a.name.localeCompare(b.name)).map((agent) => <Check key={agent.id} label={agent.name} checked={filter.agent.includes(agent.id)} onChange={() => setFilter({ ...filter, agent: toggled({ list: filter.agent, value: agent.id }) })}><Face agent={agent} size={20} /></Check>)}
            </FilterSub>
          </MenuCard>
        </DropdownMenu>
      </span>
    </header>
    <ErrorNote message={work.error?.message} />
    <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto px-6 pt-4 pb-4">
      {columns.map((column) => <Lane key={column.state} column={column} byId={byId} loaded={!!work.data} />)}
    </div>
  </section>
}

function FilterSub({ label, icon, count, children }: { label: string; icon: ReactNode; count: number; children: ReactNode }) {
  return <DropdownMenuFilter><DropdownMenuSub>
    <DropdownMenuSubTrigger>
      <span className="grid size-4 place-items-center text-mute">{icon}</span>
      <span className="min-w-0 flex-1">{label}</span>
      {count > 0 && <span className="text-xs text-mute tabular-nums">{count}</span>}
      <I icon={ArrowRight01Icon} />
    </DropdownMenuSubTrigger>
    <DropdownMenuContent side="right" align="start" sideOffset={6} className="flex max-h-(--available-height) w-[240px] flex-col overflow-hidden">
      <div className="relative mx-0.5 mt-0.5 mb-1 shrink-0">
        <I icon={Search01Icon} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-mute" />
        <DropdownMenuInput placeholder={`Filter by ${label.toLowerCase()}…`} aria-label={`Filter by ${label.toLowerCase()}`} className="h-8 w-full rounded-md border-0 bg-soft pr-2 pl-8 text-sm text-ink outline-none" />
      </div>
      <DropdownMenuList className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</DropdownMenuList>
      <DropdownMenuEmpty className="px-2 py-1.5 text-sm text-mute">Nothing matches</DropdownMenuEmpty>
    </DropdownMenuContent>
  </DropdownMenuSub></DropdownMenuFilter>
}

function Check({ label, checked, onChange, children }: { label: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return <DropdownMenuCheckboxItem label={label} checked={checked} onCheckedChange={onChange}>
    <span className="grid size-5 shrink-0 place-items-center">{children}</span>
    <span className="min-w-0 truncate">{label}</span>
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

const HINT: Record<Column['state'], string> = {
  needs_you: 'Questions and approvals waiting on you',
  working: 'Tasks an agent is doing right now',
  in_review: 'Work waiting for someone to check it',
  done: 'Finished work',
}

function Lane({ column, byId, loaded }: { column: Column; byId: Map<string, Agent>; loaded: boolean }) {
  return <section aria-label={column.label} className="flex min-w-[220px] flex-1 basis-0 flex-col">
    <h2 className="m-0 flex h-9 shrink-0 items-center gap-2 px-1 text-[13px] font-medium text-ink">
      <StatusMark mark={STATE_MARK[column.state]} size={14} still />{column.label}<span className="font-normal text-mute tabular-nums">{column.threads.length}</span>
    </h2>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pt-1 pb-2">
      {column.threads.map((thread) => { const agent = byId.get(thread.agentId); return agent && <Card key={thread.id} thread={thread} agent={agent} /> })}
      {loaded && column.threads.length === 0 && <p className="m-0 flex h-[88px] shrink-0 items-center justify-center rounded-lg border border-dashed border-hair px-4 text-center text-[13px]/[18px] text-mute">{HINT[column.state]}</p>}
    </div>
  </section>
}

function Card({ thread, agent }: { thread: Work; agent: Agent }) {
  const { steps, waitingOn } = thread.progress
  return <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })}
    title={waitingOn ? `Waiting on: ${waitingOn}` : undefined}
    className="flex h-[88px] shrink-0 flex-col justify-between rounded-lg border-[0.5px] border-hair bg-card px-3 py-2.5 no-underline transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]">
    <span className="line-clamp-2 text-[14px]/[20px] text-ink">{thread.title}</span>
    <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-mute">
      <Face agent={agent} size={18} snug />
      <span className="truncate">{agent.name}</span>
      <time dateTime={thread.updatedAt} className="shrink-0 tabular-nums">· {ago(thread.updatedAt)}</time>
      {steps.length > 0 && <span className="ml-auto shrink-0 tabular-nums">{steps.filter((step) => step.done).length}/{steps.length}</span>}
    </span>
  </a>
}
