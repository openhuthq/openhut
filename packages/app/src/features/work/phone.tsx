import { useState } from 'react'
import { ArrowDown01Icon, FilterHorizontalIcon } from '@hugeicons/core-free-icons'
import type { ProgressState } from '@openhut/common/threads/progress.ts'
import { Face } from '@/components/bot-face'
import { EmptyState } from '@/components/empty-state'
import { SceneLoading } from '@/components/empty-art'
import { ErrorNote } from '@/components/error-note'
import { Row, Rows, ListRow } from '@/components/rows'
import { I } from '@/components/ui/icon'
import { PullIndicator, usePullToRefresh } from '@/components/pull-to-refresh'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuTrigger, MenuCard } from '@/components/ui/dropdown-menu'
import { threadRoute } from '@/config/paths'
import { ago } from '@/lib/format'
import { useScrollMemory } from '@/lib/scroll-memory'
import { useBots } from '@/db/bots'
import { navigate, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import { useWork } from '@/features/work/api'
import { Badge, LaneTitle, NoMatches } from '@/features/work/board'
import { STATE_POSE, filterBoard, filterSearch, phoneGroups, readFilter, toggled, unmatched } from '@/features/work/model'

const FILTER = 'grid size-11 place-items-center rounded-full border-0 bg-transparent text-action data-popup-open:bg-hover'

export function PhoneWork() {
  const roster = useBots()
  const bots = roster.data ?? []
  const work = useWork()
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const pull = usePullToRefresh({ container: scroller, onRefresh: () => Promise.all([work.refetch(), roster.refetch()]) })
  useScrollMemory({ key: 'work', element: scroller })
  const filter = readFilter(useSearch())
  const columns = filterBoard({ threads: work.data ?? [], filter })
  const groups = phoneGroups(columns)
  const noMatches = work.data && unmatched({ filter, columns })
  const [open, setOpen] = useState<Partial<Record<ProgressState, boolean>>>({})
  const pick = (bot: string[]) => navigate(`/work${filterSearch({ ...filter, agent: bot })}`, true)
  const byId = new Map(bots.map((bot) => [bot.id, bot]))
  const people = bots.filter((bot) => (work.data ?? []).some((thread) => thread.agentId === bot.id)).sort((a, b) => a.name.localeCompare(b.name))
  return <section aria-label="Work" className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <header className="flex h-13 shrink-0 items-center justify-between px-4">
      <h1 className="m-0 text-[20px]/[26px] font-semibold tracking-[-.02em] text-ink">Work</h1>
      {people.length > 1 && <DropdownMenu>
        <DropdownMenuTrigger aria-label="Filter by bot" className={cn(FILTER, filter.agent.length > 0 && 'bg-[color-mix(in_oklch,var(--action)_14%,transparent)]')}>
          <I icon={FilterHorizontalIcon} size={20} />
        </DropdownMenuTrigger>
        <MenuCard label="Bots">{people.map((bot) => <DropdownMenuCheckboxItem key={bot.id} closeOnClick={false} checked={filter.agent.includes(bot.id)} onCheckedChange={() => pick(toggled({ list: filter.agent, value: bot.id }))}>
          <Face bot={bot} size={20} still /><span className="min-w-0 truncate">{bot.name}</span>
        </DropdownMenuCheckboxItem>)}</MenuCard>
      </DropdownMenu>}
    </header>
    <ErrorNote message={work.error?.message ?? roster.error?.message} />
      {(work.error || roster.error) && <Button variant="link" className="self-center" disabled={work.isFetching || roster.isFetching} onClick={() => { void work.refetch(); void roster.refetch() }}>Try again</Button>}
    {(work.isPending || (groups.length > 0 && roster.isPending)) && <SceneLoading />}
    {noMatches && <NoMatches />}
    {work.data && !groups.length && !noMatches && <EmptyState mood="asleep" line="Nothing in progress yet. When a bot takes on work in a thread, it shows up here." className="m-auto px-8 text-center" />}
    {groups.length > 0 && !roster.isPending && <div ref={setScroller} data-scroll-root className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6">
        <PullIndicator {...pull} />
        {groups.map(({ column, open: start }) => {
          const opened = open[column.state] ?? start
          return <section key={column.state} aria-label={column.label} className="flex flex-col">
            <ListRow aria-expanded={opened} onClick={() => setOpen({ ...open, [column.state]: !opened })}>
              <LaneTitle column={column} />
              <I icon={ArrowDown01Icon} size={16} className={cn('ml-auto text-mute transition-transform', !opened && '-rotate-90')} />
            </ListRow>
            {opened && <Rows>{column.threads.flatMap((thread) => {
              const bot = byId.get(thread.agentId)
              if (!bot) return [<p key={thread.id} className="m-0 px-4 py-3 text-sm text-mute">Bot unavailable</p>]
              const { waitingOn } = thread.progress
              return [<Row key={thread.id} icon={<Badge state={column.state}><Face bot={bot} size={28} state={STATE_POSE[column.state]} snug still /></Badge>} title={<span className="line-clamp-2 whitespace-normal wrap-anywhere">{thread.title}</span>}
                note={waitingOn ? `${bot.name}: ${waitingOn}` : <span className="flex items-baseline gap-1"><span className="min-w-0 truncate">{bot.name}</span><span className="shrink-0 whitespace-nowrap">· {ago(thread.updatedAt)}</span></span>}
                onClick={() => navigate(threadRoute({ botId: thread.agentId, threadId: thread.id }))} />]
            })}</Rows>}
          </section>
        })}
      </div>}
  </section>
}
