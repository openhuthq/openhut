import type { ReactNode, Ref } from 'react'
import { Cancel01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { I } from '@/components/ui/icon'
import { ErrorNote } from '@/components/error-note'
import { PlaceMark } from '@/components/place-icon'
import { threadRoute } from '@/config/paths'
import { Face } from '@/components/bot-face'
import { useBots } from '@/db/bots'
import { settlementTarget } from '@/db/settle'
import { useThreads } from '@/db/threads'
import { SettledInPlace, useInPlace, useSettleActions } from '@/features/threads/components/settle-actions'
import { useRows, THREAD_ICONS, ThreadTitle, SnoozeButton } from '@/features/threads/components/thread-list'
import { groupsOf, markOf, shownTitle, sideThreads, type Row } from '@/features/threads/thread-row'
import { memberOf } from '@/lib/places'
import { ago } from '@/lib/format'
import { open } from '@/lib/router'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import type { Tracked } from './tracked-threads'

const ROW = 'mx-1.5 flex h-[38px] shrink-0 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-normal text-ink no-underline hover:bg-hover pointer-coarse:h-11'

export function useBotThreads(botId: string, tracked: Tracked[] = []) {
  const threads = useThreads()
  const delegated = new Map(tracked.map(row => [row.id, row]))
  const all = sideThreads(threads.data ?? []).flatMap(thread => {
    if (thread.archived || thread.snoozedUntil || thread.id === botId || !memberOf({ thread, botId })) return []
    // A cached copy must not turn a run into an ordinary thread.
    const row = delegated.get(thread.id)
    if (row && (row.to !== 'thread' || row.agentId !== thread.agentId)) return []
    return [row?.activeWork || row?.mark === 'working' ? { ...thread, activeWork: true } : thread]
  })
  const rows = useRows(all)
  const needs = rows.filter((row) => markOf(row) === 'needs').length
  return { pending: threads.isPending, error: threads.error, rows, needs }
}

export function HeadIcon({ icon, label, active, badge, onClick, ref }: { ref?: Ref<HTMLButtonElement>; icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button size="icon" variant="ghost" ref={ref} aria-label={label} title={label} aria-pressed={active} onClick={onClick} className="phone:[&_svg]:size-5">
    <I icon={icon} size={15} />{badge}
  </Button></Tooltip>
}

export type BotThreads = ReturnType<typeof useBotThreads>

export function ThreadsList({ botId, threadId, list, onClose }: { botId: string; threadId: string; list: BotThreads; onClose: () => void }) {
  const { rows, pending, error } = list
  const { busy, saving, blocked, change, feedback, settled, reopen } = useSettleActions({ agentId: botId, open: rows.map((row) => row.thread) })
  const kept = useInPlace({ rows, idOf: (row) => row.thread.id, settled, saving })
  const groups = groupsOf({ rows: kept.rows })
  const bot = useBots().data?.find((each) => each.id === botId)
  return <div data-thread-scope>
    <header className="flex h-11 items-center gap-1 border-b-[0.5px] border-hair pr-1.5 pl-3.5">
      <h2 className="m-0 text-sm font-semibold">Threads</h2><span className="text-caption min-w-0 truncate text-mute tabular-nums">{busy ? 'Updating…' : !pending && !error && `· ${rows.filter(row => !kept.settling(row)).length}`}</span>
      <span className="flex-1" />
      <Button variant="ghost" size="sm" onClick={() => open(`threads:${botId}`)}>See all</Button>
      <Button size="icon-tight" variant="ghost" aria-label="Close threads" title="Close" onClick={onClose}><I icon={Cancel01Icon} size={14} /></Button>
    </header>
    <div className="py-1.5">
      <a href={threadRoute({ botId, threadId: botId })} aria-current={threadId === botId ? 'page' : undefined} className={cn(ROW, threadId === botId && 'bg-picked font-medium hover:bg-picked')}>
        {bot && <Face bot={bot} size={20} snug />}<span className="min-w-0 flex-1 truncate">Main chat</span>
      </a>
      <ErrorNote message={error?.message} />
      {pending && <div role="status" aria-label="Loading threads">{[0, 1, 2].map((row) => <div key={row} className="flex h-[38px] items-center px-4"><span className="h-3 w-2/3 rounded-md bg-soft" /></div>)}</div>}
      {feedback}
      {groups.map(({ label, rows }) => <div key={label}>
        <h3 className="m-0 mt-2.5 mb-1 flex items-center gap-2 px-4.5 text-caption font-medium">{THREAD_ICONS[label]}{label}<span className="text-mute">{rows.filter(row => !kept.settling(row)).length}</span></h3>
        {rows.map((row) => kept.settling(row) ? <SettledInPlace key={row.thread.id} thread={row.thread} className={ROW} disabled={busy} onReopen={() => reopen([row.thread])} expires={kept.expires(row)} /> : <ThreadLine busy={busy} disabled={busy || blocked.has(row.thread.id)} onSettle={settlementTarget(row.thread, botId) ? () => change({ threads: [row.thread] }) : undefined} key={row.thread.id} row={row} active={row.thread.id === threadId} />)}
      </div>)}
    </div>
  </div>
}

function ThreadLine({ row, active, onSettle, busy, disabled }: { busy: boolean; onSettle?: () => void; disabled: boolean; row: Row; active: boolean }) {
  const touch = useMedia(TOUCH)
  const { thread } = row
  return <div className={cn('group relative mx-1.5 rounded-lg hover:bg-hover active:bg-mid', active && 'bg-picked hover:bg-picked')}>
    <a href={threadRoute({ botId: thread.agentId, threadId: thread.id })} data-thread-id={thread.id} aria-current={active ? 'page' : undefined} className={cn(ROW, 'mx-0 hover:bg-transparent', active && 'font-medium')}>
      <ThreadTitle thread={thread} />
      <PlaceMark place={thread.place} />
      <span className="min-w-14 shrink-0 text-right text-xs font-normal text-mute-2 tabular-nums group-hover:invisible group-focus-within:invisible">{ago(thread.updatedAt)}</span>
    </a>
    {!touch && <>
      <span className={cn('absolute top-1/2 -translate-y-1/2 rounded-md opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:hidden', onSettle ? 'right-8.5' : 'right-1.5')}><SnoozeButton thread={thread} disabled={busy} /></span>
      {onSettle && <Tooltip label="Settle"><Button variant="ghost" size="icon-tight" aria-label={`Settle ${shownTitle(thread.title)}`} disabled={disabled} onClick={onSettle} className="invisible absolute top-1/2 right-1.5 -translate-y-1/2 group-hover:visible focus-visible:visible group-focus-within:visible pointer-coarse:hidden"><I icon={Tick02Icon} size={15} /></Button></Tooltip>}
    </>}
  </div>
}
