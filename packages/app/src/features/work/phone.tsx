import { Face } from '@/components/agent-face'
import { EmptyState } from '@/components/empty-state'
import { ErrorNote } from '@/components/error-note'
import { MenuCard, Row, Rows } from '@/components/kit'
import { BackButton, SheetTitle } from '@/components/push-list'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { StatusMark } from '@/components/status-mark'
import { threadRoute } from '@/config/paths'
import { ago } from '@/lib/format'
import { usePhoneBack } from '@/lib/layout'
import { useAgents } from '@/lib/queries/agents'
import { navigate, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import type { ProgressState } from '@openhut/common/threads/progress.ts'
import { useWork } from '@/features/work/api'
import { STATE_LABEL, STATE_MARK, STATES, boardColumns, filterSearch, readFilter, toggled } from '@/features/work/model'

const FILTER = 'grid size-11 place-items-center rounded-full border-0 bg-transparent text-hue-blue data-popup-open:bg-hover'

export function PhoneWork() {
  const back = usePhoneBack()
  const agents = useAgents().data ?? []
  const work = useWork()
  const filter = readFilter(useSearch())
  const shown = (work.data ?? []).filter((thread) => !filter.agent.length || filter.agent.includes(thread.agentId))
  const columns = boardColumns({ threads: shown })
  const state = filter.status[0] ?? columns.find((column) => column.threads.length)?.state ?? 'needs_you'
  const column = columns.find((each) => each.state === state)
  const pick = (next: { status?: ProgressState[]; agent?: string[] }) => navigate(`/work${filterSearch({ ...filter, ...next })}`, true)
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const people = agents.filter((agent) => (work.data ?? []).some((thread) => thread.agentId === agent.id)).sort((a, b) => a.name.localeCompare(b.name))
  return <section aria-label="Work" className="flex min-w-0 flex-1 flex-col bg-sidebar">
    <div className="flex items-center pr-2">
      <BackButton label="Home" onBack={() => back?.()} />
      {people.length > 1 && <DropdownMenu>
        <DropdownMenuTrigger aria-label="Filter by agent" className={cn(FILTER, 'ml-auto', filter.agent.length > 0 && 'bg-[color-mix(in_oklch,var(--hue-blue)_14%,transparent)]')}>
          <svg aria-hidden viewBox="0 0 16 16" width={20} height={20} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 4.5h11M4.75 8h6.5M7 11.5h2" /></svg>
        </DropdownMenuTrigger>
        <MenuCard label="Agents">{people.map((agent) => <DropdownMenuCheckboxItem key={agent.id} closeOnClick={false} checked={filter.agent.includes(agent.id)} onCheckedChange={() => pick({ agent: toggled({ list: filter.agent, value: agent.id }) })}>
          <Face agent={agent} size={20} /><span className="min-w-0 truncate">{agent.name}</span>
        </DropdownMenuCheckboxItem>)}</MenuCard>
      </DropdownMenu>}
    </div>
    <SheetTitle title="Work" done={false} />
    <ErrorNote message={work.error?.message} />
    {work.data && !work.data.length
      ? <EmptyState mood="asleep" line="Nothing in progress yet. When an agent takes on work in a thread, it shows up here." className="m-auto px-8 text-center" />
      : <>
        <div className="no-scrollbar shrink-0 overflow-x-auto px-4 pt-1 pb-3 [mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)]">
          <ToggleGroup variant="pill" className="w-max flex-nowrap pr-4" value={state} onPick={(value) => pick({ status: [value as ProgressState] })} aria-label="Status">
            {STATES.map((each) => <ToggleGroupItem key={each} value={each} className="h-9 shrink-0 gap-1.5 px-3.5 text-[15px]">
              <StatusMark mark={STATE_MARK[each]} size={14} /><span className="ml-1.5">{STATE_LABEL[each]}</span><span className="ml-1.5 tabular-nums opacity-60">{columns.find((one) => one.state === each)?.threads.length ?? 0}</span>
            </ToggleGroupItem>)}
          </ToggleGroup>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+24px)]">
          {column?.threads.length
            ? <Rows>{column.threads.flatMap((thread) => { const agent = byId.get(thread.agentId); return agent ? [<Row key={thread.id} icon={<span className="-m-1.5 grid"><Face agent={agent} size={34} /></span>} title={thread.title} note={thread.progress.waitingOn ? `${agent.name}: ${thread.progress.waitingOn}` : `${agent.name} · ${ago(thread.updatedAt)} ago`} onClick={() => navigate(threadRoute({ agentId: thread.agentId, threadId: thread.id }))} />] : [] })}</Rows>
            : <p className="m-0 py-10 text-center text-[15px] text-mute">Nothing in {STATE_LABEL[state]}.</p>}
        </div>
      </>}
  </section>
}
