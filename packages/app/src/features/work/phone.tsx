import { useState } from 'react'
import { ArrowDown01Icon, FilterHorizontalIcon } from '@hugeicons/core-free-icons'
import type { ProgressState } from '@openhut/common/threads/progress.ts'
import { Face } from '@/components/agent-face'
import { EmptyState } from '@/components/empty-state'
import { ErrorNote } from '@/components/error-note'
import { I, MenuCard, Row, Rows } from '@/components/kit'
import { PhoneHeader } from '@/components/push-list'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { threadRoute } from '@/config/paths'
import { ago } from '@/lib/format'
import { usePhoneBack } from '@/lib/layout'
import { useAgents } from '@/lib/queries/agents'
import { navigate, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import { useWork } from '@/features/work/api'
import { Badge, LaneTitle, NoMatches } from '@/features/work/board'
import { STATE_POSE, filterBoard, filterSearch, phoneGroups, readFilter, toggled, unmatched } from '@/features/work/model'

const FILTER = 'grid size-11 place-items-center rounded-full border-0 bg-transparent text-action data-popup-open:bg-hover'

export function PhoneWork() {
  const back = usePhoneBack()
  const agents = useAgents().data ?? []
  const work = useWork()
  const filter = readFilter(useSearch())
  const columns = filterBoard({ threads: work.data ?? [], filter })
  const groups = phoneGroups(columns)
  const noMatches = work.data && unmatched({ filter, columns })
  const [open, setOpen] = useState<Partial<Record<ProgressState, boolean>>>({})
  const pick = (agent: string[]) => navigate(`/work${filterSearch({ ...filter, agent })}`, true)
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const people = agents.filter((agent) => (work.data ?? []).some((thread) => thread.agentId === agent.id)).sort((a, b) => a.name.localeCompare(b.name))
  return <section aria-label="Work" className="flex min-w-0 flex-1 flex-col">
    <PhoneHeader back title="Work" label="Work" onClose={back} action={people.length > 1 && <DropdownMenu>
        <DropdownMenuTrigger aria-label="Filter by agent" className={cn(FILTER, 'ml-auto', filter.agent.length > 0 && 'bg-[color-mix(in_oklch,var(--action)_14%,transparent)]')}>
          <I icon={FilterHorizontalIcon} size={20} />
        </DropdownMenuTrigger>
        <MenuCard label="Agents">{people.map((agent) => <DropdownMenuCheckboxItem key={agent.id} closeOnClick={false} checked={filter.agent.includes(agent.id)} onCheckedChange={() => pick(toggled({ list: filter.agent, value: agent.id }))}>
          <Face agent={agent} size={20} still /><span className="min-w-0 truncate">{agent.name}</span>
        </DropdownMenuCheckboxItem>)}</MenuCard>
      </DropdownMenu>} />
    <ErrorNote message={work.error?.message} />
    {noMatches && <NoMatches />}
    {work.data && !groups.length && !noMatches && <EmptyState mood="asleep" line="Nothing in progress yet. When an agent takes on work in a thread, it shows up here." className="m-auto px-8 text-center" />}
    {groups.length > 0 && <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6">
        {groups.map(({ column, open: start }) => {
          const opened = open[column.state] ?? start
          return <section key={column.state} aria-label={column.label} className="flex flex-col">
            <Button type="button" variant="bare" aria-expanded={opened} onClick={() => setOpen({ ...open, [column.state]: !opened })} className="flex h-11 w-full items-center gap-2 px-1 text-[15px] font-medium text-ink">
              <LaneTitle column={column} />
              <I icon={ArrowDown01Icon} size={16} className={cn('ml-auto text-mute transition-transform', !opened && '-rotate-90')} />
            </Button>
            {opened && <Rows>{column.threads.flatMap((thread) => {
              const agent = byId.get(thread.agentId)
              if (!agent) return []
              const { waitingOn } = thread.progress
              return [<Row key={thread.id} icon={<Badge state={column.state}><Face agent={agent} size={28} state={STATE_POSE[column.state]} snug still /></Badge>} title={<span className="line-clamp-2 whitespace-normal wrap-anywhere">{thread.title}</span>}
                note={waitingOn ? `${agent.name}: ${waitingOn}` : <span className="flex items-baseline gap-1"><span className="min-w-0 truncate">{agent.name}</span><span className="shrink-0 whitespace-nowrap">· {ago(thread.updatedAt)}</span></span>}
                onClick={() => navigate(threadRoute({ agentId: thread.agentId, threadId: thread.id }))} />]
            })}</Rows>}
          </section>
        })}
      </div>}
  </section>
}
