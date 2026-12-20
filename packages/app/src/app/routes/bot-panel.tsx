import type { ReactNode, Ref } from 'react'
import { Cancel01Icon, Message01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { Dot, I, ICON_BUTTON, PaneBar, PaneHead, type Tone } from '@/components/kit'
import { ErrorNote } from '@/components/error-note'
import { PlaceMark } from '@/components/place-icon'
import { threadRoute } from '@/config/paths'
import { useThreads } from '@/features/threads/api/threads'
import { SettledInPlace, useInPlace, useSettleActions } from '@/features/threads/components/settle-actions'
import { useRows, THREAD_ICONS, ThreadTitle, SnoozeButton } from '@/features/threads/components/thread-list'
import { groupsOf, markOf, shownTitle, sideThreads, type Row } from '@/features/threads/sidebar'
import { memberOf } from '@/lib/places'
import { ago } from '@/lib/format'
import { open } from '@/lib/router'
import { cn } from '@/lib/utils'

export const COMPUTER_PANE = 'computer'

const ROW = 'mx-1.5 flex h-[38px] shrink-0 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-normal text-ink no-underline hover:bg-hover'
const HEAD_BUTTON = 'flex h-7 items-center gap-1 rounded-md px-2 text-xs font-normal text-ink no-underline hover:bg-hover'
const FLOAT = 'absolute z-20 flex flex-col overflow-hidden rounded-lg border border-hair bg-card shadow-pop'

export function useBotThreads(botId: string) {
  const threads = useThreads()
  const all = sideThreads((threads.data ?? []).filter((thread) => !thread.archived && !thread.snoozedUntil && thread.id !== botId && memberOf({ thread, botId })))
  const rows = useRows(all)
  const needs = rows.filter((row) => markOf(row) === 'needs').length
  return { pending: threads.isPending, error: threads.error, rows, needs }
}

export function HeadIcon({ icon, label, active, badge, onClick, ref }: { ref?: Ref<HTMLButtonElement>; icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button ref={ref} type="button" variant="bare" aria-label={label} title={label} aria-pressed={active} onClick={onClick} className={cn(ICON_BUTTON, 'relative size-7 rounded-md phone:text-ink phone:[&_svg]:size-5', active ? 'bg-picked text-ink' : 'text-mute hover:text-ink')}>
    <I icon={icon} size={15} />{badge}
  </Button></Tooltip>
}

export function NeedsBadge({ count }: { count: number }) {
  return count ? <span className="absolute -top-0.5 -right-0.5 h-[17px] min-w-[17px] rounded-full border-2 border-canvas bg-wait px-1 text-center text-[10px]/[13px] font-bold text-ink tabular-nums">{count}</span> : null
}

export function ThreadsCard({ bot, threadId, onClose }: { bot: Bot; threadId: string; onClose: () => void }) {
  const { rows, pending, error } = useBotThreads(bot.id)
  const { busy, saving, blocked, change, feedback, settled, reopen } = useSettleActions({ agentId: bot.id, open: rows.map((row) => row.thread) })
  const kept = useInPlace({ rows, idOf: (row) => row.thread.id, settled, saving })
  const groups = groupsOf({ rows: kept.rows })
  return <section data-thread-scope aria-label="Threads" className={cn(FLOAT, 'top-12 right-2 max-h-[min(calc(100%-56px),max(160px,calc(100%-200px)))] w-[min(340px,calc(100%-1rem))] animate-[fadein_.15s_ease-out]')}>
    <header className="flex h-11 shrink-0 items-center gap-1 border-b-[0.5px] border-hair pr-1.5 pl-3.5">
      <h2 className="m-0 text-sm font-semibold">Threads</h2><span className="text-[13px] min-w-0 truncate text-mute tabular-nums">{busy ? 'Updating…' : !pending && !error && `· ${rows.filter(row => !kept.settling(row)).length}`}</span>
      <span className="flex-1" />
      <Button type="button" variant="bare" data-fallback onClick={() => open(`threads:${bot.id}`)} className={HEAD_BUTTON}>See all</Button>
      <Button type="button" variant="bare" aria-label="Close threads" title="Close" onClick={onClose} className={cn(ICON_BUTTON, 'size-7 rounded-md text-mute')}><I icon={Cancel01Icon} size={14} /></Button>
    </header>
    <div className="no-scrollbar min-h-0 overflow-y-auto overscroll-contain py-1.5">
      <a href={threadRoute({ botId: bot.id, threadId: bot.id })} aria-current={threadId === bot.id ? 'page' : undefined} className={cn(ROW, threadId === bot.id && 'bg-picked font-semibold hover:bg-picked')}>
        <I icon={Message01Icon} size={15} className="shrink-0 text-mute" /><span className="min-w-0 flex-1 truncate">Main chat</span>
      </a>
      <ErrorNote message={error?.message} />
      {pending && <div role="status" aria-label="Loading threads">{[0, 1, 2].map((row) => <div key={row} className="flex h-[38px] items-center px-4"><span className="h-3 w-2/3 rounded-md bg-soft" /></div>)}</div>}
      {feedback}
      {groups.map(({ label, rows }) => <div key={label}>
        <h3 className="m-0 mt-2.5 mb-1 flex items-center gap-2 px-4.5 text-[13px] font-medium">{THREAD_ICONS[label]}{label}<span className="text-mute">{rows.filter(row => !kept.settling(row)).length}</span></h3>
        {rows.map((row) => kept.settling(row) ? <SettledInPlace key={row.thread.id} thread={row.thread} className={ROW} disabled={busy} onReopen={() => reopen([row.thread])} expires={kept.expires(row)} /> : <ThreadLine busy={busy} disabled={busy || blocked.has(row.thread.id)} onSettle={() => change({ threads: [row.thread] })} key={row.thread.id} row={row} active={row.thread.id === threadId} />)}
      </div>)}
    </div>
  </section>
}

function ThreadLine({ row, active, onSettle, busy, disabled }: { busy: boolean; onSettle: () => void; disabled: boolean; row: Row; active: boolean }) {
  const { thread } = row
  return <div className="group relative">
    <a href={threadRoute({ botId: thread.agentId, threadId: thread.id })} data-thread-id={thread.id} aria-current={active ? 'page' : undefined} className={cn(ROW, active && 'bg-picked font-semibold hover:bg-picked')}>
      <ThreadTitle thread={thread} />
      <PlaceMark place={thread.place} />
      <span className="min-w-14 shrink-0 text-right text-[12.5px] font-normal text-mute-2 tabular-nums group-hover:invisible group-focus-within:invisible">{ago(thread.updatedAt)}</span>
    </a>
    <span className="absolute top-1/2 right-10 -translate-y-1/2 rounded-md bg-card opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:hidden"><SnoozeButton thread={thread} disabled={busy} /></span>
    <Tooltip label="Settle"><Button type="button" variant="bare" aria-label={`Settle ${shownTitle(thread.title)}`} disabled={disabled} onClick={onSettle} className="absolute top-1/2 right-3 grid size-7 -translate-y-1/2 place-items-center rounded-md p-0 text-mute opacity-0 group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100 hover:bg-hover hover:text-ink pointer-coarse:hidden"><I icon={Tick02Icon} size={15} /></Button></Tooltip>
  </div>
}

function stateOf({ bot, browsing }: { bot: Bot; browsing: boolean }): [Tone | undefined, string] {
  if (bot.asleep) return [undefined, 'Asleep']
  if (bot.health === 'starting') return ['wait', 'Starting']
  if (bot.health === 'not_answering' || bot.health === 'setup_failed' || bot.health === 'no_seat') return ['bad', 'Not answering']
  return ['on', browsing ? 'Browsing' : 'Awake']
}

export function ComputerDot({ bot, browsing }: { bot: Bot; browsing: boolean }) {
  const [tone] = stateOf({ bot, browsing })
  return <span className="absolute top-1.5 right-1.5 grid size-2.5 place-items-center rounded-full bg-canvas"><Dot tone={tone ?? 'off'} /></span>
}

// The computer as a tab in the split: its name and status are the tab, Take over sits beside enlarge.
export function ComputerPane({ preview, headerActions, actions, sheet, bare, enlarged, tabs, onEnlarge, onClose }: { preview?: ReactNode; headerActions?: ReactNode; actions?: ReactNode; sheet?: boolean; bare?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-card phone:bg-canvas">
    {!bare && <PaneHead sheet={sheet} tabs={tabs} title={<span className={cn('min-w-0 truncate font-medium', sheet && 'text-[17px] font-semibold')}>Computer</span>} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose}>{headerActions}</PaneHead>}
    {!bare && actions && <PaneBar><span className="flex-1" />{actions}</PaneBar>}
    <div className={cn('flex min-h-0 flex-1 flex-col', bare ? 'bg-black' : 'overflow-y-auto', !bare && (sheet ? 'justify-center bg-[#0b0d10] p-2 [container-type:size]' : 'p-3.5'))}>{preview}</div>
  </div>
}
