import type { ReactNode } from 'react'
import { ArrowRight01Icon, Cancel01Icon, CircleIcon, FilterHorizontalIcon, GitPullRequestIcon, KanbanIcon, Search01Icon, UserIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Face } from '@/components/agent-face'
import { Creature } from '@/components/creature'
import { PersonFace } from '@/components/custom/person-face'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuEmpty, DropdownMenuFilter, DropdownMenuInput, DropdownMenuList, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/empty-state'
import { ErrorNote } from '@/components/error-note'
import { I, MenuCard, ICON_BUTTON, PICKED } from '@/components/kit'
import { StatusMark } from '@/components/status-mark'
import { threadRoute } from '@/config/paths'
import { ago } from '@/lib/format'
import { useAgents } from '@/lib/queries/agents'
import { usePeople } from '@/lib/queries/people'
import { navigate, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import { useWork } from '@/features/work/api'
import { STATE_LABEL, STATE_MARK, STATE_POSE, STATES, filterBoard, filterSearch, linkTip, readFilter, shownLinks, toggled, unmatched, type BoardFilter, type Column, type Work } from '@/features/work/model'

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
      <h1 className="m-0 text-sm font-medium text-ink">Work</h1>
      <span className="ml-auto flex min-w-0 items-center gap-1.5">
        {filter.status.length > 0 && <Chip icon={<StatusMark mark="todo" size={13} />} field="Status" values={filter.status.map((state) => ({ id: state, name: STATE_LABEL[state], mark: <StatusMark mark={STATE_MARK[state]} size={13} still /> }))} many="statuses" onRemove={() => setFilter({ ...filter, status: [] })} />}
        {filter.agent.length > 0 && <Chip icon={<I icon={UserIcon} size={13} />} field="Agent" values={filter.agent.map((id) => {
          const agent = byId.get(id)
          return { id, name: agent?.name ?? 'Unknown agent', mark: agent && <Face agent={agent} size={14} still /> }
        })} many="agents" onRemove={() => setFilter({ ...filter, agent: [] })} />}
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Filter" title="Filter" className={cn(ICON_BUTTON, 'size-7 rounded-md data-popup-open:bg-picked', on && PICKED)}><I icon={FilterHorizontalIcon} size={15} /></DropdownMenuTrigger>
          <MenuCard label="Filter" row>
            <FilterSub label="Status" icon={<StatusMark mark="todo" size={16} />} count={filter.status.length}>
              {STATES.map((state) => <Check key={state} label={STATE_LABEL[state]} checked={filter.status.includes(state)} onChange={() => setFilter({ ...filter, status: toggled({ list: filter.status, value: state }) })}><StatusMark mark={STATE_MARK[state]} size={16} still /></Check>)}
            </FilterSub>
            <FilterSub label="Agent" icon={<I icon={UserIcon} />} count={filter.agent.length}>
              {[...byId.values()].sort((a, b) => a.name.localeCompare(b.name)).map((agent) => <Check key={agent.id} label={agent.name} checked={filter.agent.includes(agent.id)} onChange={() => setFilter({ ...filter, agent: toggled({ list: filter.agent, value: agent.id }) })}><Face agent={agent} size={20} still /></Check>)}
            </FilterSub>
          </MenuCard>
        </DropdownMenu>
      </span>
    </header>
    <ErrorNote message={work.error?.message} />
    {work.data && unmatched({ columns, filter }) ? <NoMatches /> : <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto px-6 pt-4 pb-4">
      {columns.map((column) => <Lane key={column.state} column={column} byId={byId} loaded={!!work.data} />)}
    </div>}
  </section>
}

export function NoMatches() {
  return <EmptyState className="m-auto" line="No work matches these filters." action={<Button type="button" variant="secondary" onClick={() => navigate('/work', true)}>Clear filters</Button>} />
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
  return <span className="flex h-7 min-w-0 items-center divide-x-[0.5px] divide-hair rounded-md border-[0.5px] border-hair text-[13px]">
    <span className="flex h-full shrink-0 items-center gap-1.5 px-2 text-body"><span className="flex text-mute">{icon}</span>{field}</span>
    <span className="flex h-full shrink-0 items-center px-2 text-mute">{values.length > 1 ? 'is any of' : 'is'}</span>
    <span className="flex h-full min-w-0 items-center gap-1.5 px-2 text-ink">
      <span className="flex shrink-0 items-center gap-0.5">{values.slice(0, 3).map((value) => <span key={value.id} className="flex">{value.mark}</span>)}</span>
      <span className="truncate">{values.length > 2 ? `${values.length} ${many}` : values.map((value) => value.name).join(', ')}</span>
    </span>
    <Button type="button" variant="bare" aria-label={`Remove ${field.toLowerCase()} filter`} title="Remove filter" onClick={onRemove} className="grid h-full w-7 shrink-0 place-items-center rounded-none rounded-r-md text-mute hover:bg-hover hover:text-ink"><I icon={Cancel01Icon} size={12} /></Button>
  </span>
}

const EMPTY: Record<Column['state'], [string, string]> = {
  needs_you: ['You’re all caught up', 'Questions and approvals for you land here.'],
  working: ['No one’s working', 'Give an agent a task and it shows up here.'],
  in_review: ['Nothing to review', 'Work waiting for someone to check it.'],
  done: ['Nothing settled this week', 'Settled and finished work stays here for 7 days.'],
}
const STEP_TONE: Record<Column['state'], string> = { needs_you: 'bg-[#c7880a]', working: 'bg-[#2b8ae8]', in_review: 'bg-[#1f9d5c]', done: 'bg-mute-2' }
const PR_TONE: Record<string, string> = { merged: 'text-hue-violet', closed: 'text-fail', gone: 'text-mute-2' }
function linkTone(link: Work['progress']['links'][number]) {
  if (link.kind === 'issue') return 'text-mute-2'
  if (link.checks === 'failing' && link.state !== 'merged') return 'text-fail'
  return PR_TONE[link.state ?? ''] ?? 'text-mute-2'
}

const CARD = 'flex h-[120px] shrink-0 gap-2 rounded-lg py-3 pr-3 pl-2'
const CHIP = 'flex h-5 shrink-0 items-center gap-1 rounded-md border-[0.5px] border-hair px-1.5 text-xs text-mute tabular-nums'

function Lane({ column, byId, loaded }: { column: Column; byId: Map<string, Agent>; loaded: boolean }) {
  return <section aria-label={column.label} className="flex min-w-[220px] flex-1 basis-0 flex-col">
    <h2 className="m-0 flex h-9 shrink-0 items-center gap-2 px-1 text-[13px] font-medium text-ink"><LaneTitle column={column} /></h2>
    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pt-1 pb-2">
      {column.threads.map((thread) => { const agent = byId.get(thread.agentId); return agent && <Card key={thread.id} thread={thread} agent={agent} state={column.state} /> })}
      {loaded && column.threads.length === 0 && <Empty state={column.state} />}
    </div>
  </section>
}

export function LaneTitle({ column }: { column: Column }) {
  return <><StatusMark mark={STATE_MARK[column.state]} size={14} still />{column.label}<span className="font-normal text-mute tabular-nums">{column.threads.length}</span></>
}

export function Badge({ state, children }: { state: Column['state']; children: ReactNode }) {
  return <span className="relative flex size-7 shrink-0">
    {children}
    <span className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-card"><StatusMark mark={STATE_MARK[state]} size={12} still /></span>
  </span>
}

function Empty({ state }: { state: Column['state'] }) {
  const [title, hint] = EMPTY[state]
  return <div className={cn(CARD, 'border border-dashed border-hair')}>
    <span className="flex w-12 shrink-0 justify-center"><Badge state={state}><Creature id={`work-${state}`} size={28} snug still className="opacity-45 grayscale" /></Badge></span>
    <span className="flex min-w-0 flex-col gap-1">
      <span className="text-sm/5 text-body">{title}</span>
      <span className="text-[13px]/[18px] text-mute">{hint}</span>
    </span>
  </div>
}

function Card({ thread, agent, state }: { thread: Work; agent: Agent; state: Column['state'] }) {
  const { steps, waitingOn, owner, links } = thread.progress
  const person = usePeople().data?.find((each) => each.email === owner)
  const handle = owner?.split('@')[0] ?? ''
  const name = person?.name ?? handle.charAt(0).toUpperCase() + handle.slice(1)
  const done = steps.filter((step) => step.done).length
  const { shown, more } = shownLinks(links)
  return <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} target="_blank" rel="noopener"
    title={waitingOn ? `Waiting on: ${waitingOn}` : undefined}
    className="group flex h-[120px] shrink-0 gap-3 rounded-lg border-[0.5px] border-hair bg-card p-3 no-underline transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]">
    <span className="relative flex size-9 shrink-0">
      <Face agent={agent} size={36} state={STATE_POSE[state]} snug still />
      <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-card transition-colors group-hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]"><StatusMark mark={STATE_MARK[state]} size={14} still /></span>
    </span>
    <span className="flex min-w-0 flex-1 flex-col gap-2">
    <span className="flex h-[18px] min-w-0 items-center gap-1.5 text-xs text-mute">
      <span className="truncate">{agent.name}</span>
      <span className="text-mute-2">·</span>
      <time dateTime={thread.updatedAt} className="shrink-0 tabular-nums">{ago(thread.updatedAt)}</time>
      {owner && <span className="ml-auto flex shrink-0 items-center gap-1.5" title={state === 'needs_you' ? `Waiting on ${name}` : `Owner: ${name}`}>
        <span className={state === 'needs_you' ? 'text-ink' : undefined}>{name.split(' ')[0]}</span>
        <PersonFace name={name} email={owner} size={18} title="" />
      </span>}
    </span>
    <span className="line-clamp-2 h-10 text-sm/5 text-ink">{thread.title}</span>
    <span className="flex h-5 min-w-0 items-center gap-2">
      <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {shown.map((link) => <span key={link.url} title={linkTip(link)} className={CHIP}>
          <I icon={link.kind === 'pr' ? GitPullRequestIcon : CircleIcon} size={11} className={linkTone(link)} />{link.label}
        </span>)}
        {more > 0 && <span className={CHIP}>+{more}</span>}
      </span>
      {steps.length > 0 && <span className="flex shrink-0 items-center gap-2" title={`${done} of ${steps.length} steps done`}>
        <span className="flex gap-[3px]">{steps.map((step, index) => <i key={index} className={cn('block h-1 w-3 rounded-full', step.done ? STEP_TONE[state] : 'bg-soft')} />)}</span>
        <span className="text-xs text-mute tabular-nums">{done}/{steps.length}</span>
      </span>}
    </span>
    </span>
  </a>
}
