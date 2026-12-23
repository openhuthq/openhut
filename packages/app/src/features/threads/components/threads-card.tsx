import { useState, type ReactElement, type ReactNode, type Ref } from 'react'
import { Archive02Icon, ArrowExpand01Icon, ArrowRight01Icon, ArrowShrink01Icon, Cancel01Icon, Clock01Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip } from '@/components/ui/tooltip'
import { I } from '@/components/ui/icon'
import { LoadError } from '@/components/error-note'
import { PlaceMark } from '@/components/place-icon'
import { StatusMark } from '@/components/status-mark'
import { threadRoute } from '@/config/paths'
import { Face } from '@/components/bot-face'
import { useBots } from '@/db/bots'
import { busyNow } from '@/db/presence'
import { running, settlementTarget } from '@/db/settle'
import { useListedThreads, useRenameThread, useThreads } from '@/db/threads'
import { SettledInPlace, useInPlace, useSettleActions } from '@/features/threads/components/settle-actions'
import { PickBox, RenameField, ThreadMenu, useRows, ThreadTitle, SnoozeButton, snoozeLabel } from '@/features/threads/components/thread-list'
import { groupsOf, markOf, shownTitle, sideThreads, type Row } from '@/features/threads/thread-row'
import { memberOf, type SourcedThread } from '@/lib/places'
import { ago } from '@/lib/format'
import { useMoreBelow } from '@/lib/more-below'
import { useCopy } from '@/components/copy-button'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'
import type { Tracked } from './tracked-threads'

const ROW = 'mx-1.5 flex h-[38px] shrink-0 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-normal text-ink no-underline outline-none hover:bg-hover focus-visible:bg-hover phone:h-11 pointer-coarse:h-11'
const ON_HOVER = 'hidden group-hover:flex group-focus-within:flex group-has-data-popup-open:flex'
const TAP = "after:absolute after:inset-x-0 after:-inset-y-2 after:content-['']"

export function useBotThreads(botId: string, tracked: Tracked[] = []) {
  const threads = useThreads()
  const rows = useRows(botThreads({ threads: threads.data ?? [], botId, tracked }))
  const awake = rows.filter((row) => !row.thread.snoozedUntil)
  const needs = awake.filter((row) => markOf(row) === 'needs').length
  return { pending: threads.isPending, error: threads.error, isFetching: threads.isFetching, refetch: threads.refetch, rows: awake, snoozed: rows.filter((row) => row.thread.snoozedUntil), needs, tracked }
}

export function botThreads({ threads, botId, tracked }: { threads: SourcedThread[]; botId: string; tracked: Tracked[] }) {
  const delegated = new Map(tracked.map(row => [row.id, row]))
  return sideThreads(threads).flatMap(thread => {
    if (thread.id === botId || !memberOf({ thread, botId })) return []
    // Shared conversations are readable, but the owning bot handles Reopen.
    if (thread.archived && !settlementTarget(thread, botId)) return []
    // A cached copy must not turn a run into an ordinary thread.
    const row = delegated.get(thread.id)
    if (row && (row.to !== 'thread' || row.agentId !== thread.agentId)) return []
    return [row?.activeWork || row?.mark === 'working' ? { ...thread, activeWork: true } : thread]
  })
}

export function HeadIcon({ icon, label, active, badge, onClick, ref }: { ref?: Ref<HTMLButtonElement>; icon: IconSvgElement; label: string; active: boolean; badge?: ReactNode; onClick: () => void }) {
  return <Tooltip label={label}><Button size="icon" variant="ghost" ref={ref} aria-label={label} title={label} aria-pressed={active} onClick={onClick} className="phone:[&_svg]:size-5">
    <I icon={icon} size={15} />{badge}
  </Button></Tooltip>
}

export type BotThreads = ReturnType<typeof useBotThreads>

export function ThreadsList({ botId, threadId, list, enlarged, onEnlarge, onClose }: { botId: string; threadId: string; list: BotThreads; enlarged: boolean; onEnlarge: (enlarged: boolean) => void; onClose: () => void }) {
  const { pending, error, tracked } = list
  const rows = [...list.rows, ...list.snoozed]
  const [unfolded, setUnfolded] = useState(false)
  const [picked, setPicked] = useState<string[] | null>(null)
  const archived = useListedThreads({ mine: false, archived: true })
  const past = botThreads({ threads: archived.data ?? [], botId, tracked })
  const { busy, saving, blocked, change, feedback, settled, reopen, batch } = useSettleActions({ agentId: botId, open: rows.map((row) => row.thread), archived: archived.data && past,
    onChange: ({ failed }) => setPicked((ids) => ids && failed.length ? failed.map((thread) => thread.id) : null) })
  const inBatch = new Set(batch.map((thread) => thread.id))
  // A thread settled while the card is open keeps its row, with Reopen, until the card closes.
  const stay = past.filter((thread) => !inBatch.has(thread.id)).map((thread) => ({ ...thread, expires: Infinity }))
  const kept = useInPlace({ rows, idOf: (row) => row.thread.id, settled: [...settled, ...stay], saving })
  const shown = [...groupsOf({ rows: kept.rows }).flatMap((group) => group.rows), ...kept.rows.filter(({ thread }) => thread.snoozedUntil)]
  const inPlace = new Set(shown.map((row) => row.thread.id))
  const gone = past.filter((thread) => !inPlace.has(thread.id))
  const open = shown.filter((row) => !kept.settling(row) && !blocked.has(row.thread.id) && settlementTarget(row.thread, botId))
  const finished = open.filter(isFinished)
  const showBulk = enlarged && !picked && finished.length > 1
  const chosen = open.filter((row) => picked?.includes(row.thread.id)).map((row) => row.thread)
  const pick = (id: string) => setPicked((ids) => ids && (ids.includes(id) ? ids.filter((each) => each !== id) : [...ids, id]))
  const resize = () => { setPicked(null); onEnlarge(!enlarged) }
  const bot = useBots().data?.find((each) => each.id === botId)
  const scroll = useMoreBelow<HTMLDivElement>()
  const loading = pending || archived.isPending
  const any = shown.length > 0 || past.length > 0
  return <div data-thread-scope className="flex min-h-0 flex-col">
    <header className="flex h-[42px] shrink-0 items-center gap-0.5 pr-2.5 pl-4.5 phone:h-12 pointer-coarse:h-12">
      <h2 className={cn('m-0 text-sm font-semibold', showBulk && 'max-[380px]:sr-only')}>Threads</h2>
      {showBulk && <Button variant="quiet" size="sm" className="ml-1.5" disabled={busy} onClick={() => change({ threads: finished.map((row) => row.thread), bulk: true })}><span>Settle all {finished.length}<span className="phone:hidden"> finished</span></span></Button>}
      <span className="flex-1" />
      {enlarged && (picked || open.length > 0) && <Button variant="quiet" size="sm" disabled={busy} onClick={() => setPicked(picked ? null : [])}>{picked ? 'Cancel' : 'Select'}</Button>}
      {any && <Button size="icon-sm" variant="ghost" aria-label={enlarged ? 'Shrink' : 'Enlarge'} title={enlarged ? 'Shrink' : 'Enlarge'} onClick={resize}><I icon={enlarged ? ArrowShrink01Icon : ArrowExpand01Icon} size={15} /></Button>}
      <Button size="icon-sm" variant="ghost" aria-label="Close threads" title="Close" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
    </header>
    <div ref={scroll.ref} className={cn('no-scrollbar min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain pb-1.5 [overflow-anchor:none]', scroll.more && 'fade-b')}>
      <a href={threadRoute({ botId, threadId: botId })} aria-current={threadId === botId ? 'page' : undefined} className={cn(ROW, threadId === botId && 'bg-picked font-medium hover:bg-picked')}>
        {bot && <Face bot={bot} size={20} snug />}<span className="min-w-0 flex-1 truncate">Main chat</span>
      </a>
      <LoadError of={list} />
      <div className="px-1.5">{feedback}</div>
      {shown.map((row) => kept.settling(row)
        ? <SettledInPlace key={row.thread.id} thread={row.thread} avatar={<span className="grid size-5 shrink-0 place-items-center"><StatusMark mark="done" size={17} label="" className="text-pass" /></span>} className={ROW} actionClassName={TAP} disabled={busy} onReopen={() => reopen([row.thread])} expires={kept.expires(row)} />
        : picked ? <PickLine key={row.thread.id} row={row} checked={chosen.some((thread) => thread.id === row.thread.id)} disabled={busy || !open.includes(row)} onPick={() => pick(row.thread.id)} />
        : <ThreadLine key={row.thread.id} row={row} active={row.thread.id === threadId} enlarged={enlarged} busy={busy} disabled={busy || blocked.has(row.thread.id)} onSettle={settlementTarget(row.thread, botId) ? () => change({ threads: [row.thread] }) : undefined} />)}
      {loading && <div role="status" aria-label="Loading threads" className={cn(ROW, 'hover:bg-transparent')}><span className="h-3 w-2/3 rounded-md bg-soft" /></div>}
      {!picked && gone.length > 0 && <Collapsible open={unfolded} onOpenChange={setUnfolded}>
        <CollapsibleTrigger className={cn(ROW, 'w-[calc(100%-12px)] border-0 bg-transparent text-mute')}>
          <span className="grid size-5 shrink-0 place-items-center"><I icon={Archive02Icon} size={17} /></span>
          <span className="min-w-0 flex-1">Settled<span className="ml-1.5 text-mute-2 tabular-nums">{gone.length}</span></span>
          <span className={cn('transition-transform duration-200 ease-out motion-reduce:transition-none', unfolded && 'rotate-90')}><I icon={ArrowRight01Icon} size={14} /></span>
        </CollapsibleTrigger>
        <CollapsibleContent inert={!unfolded}>
          {gone.map((thread) => <SettledLine key={thread.id} thread={thread} active={thread.id === threadId} disabled={busy || blocked.has(thread.id)} onReopen={() => reopen([thread])} />)}
        </CollapsibleContent>
      </Collapsible>}
      {!error && <LoadError of={archived} line="Couldn’t load settled threads." />}
      {!loading && !error && !archived.isError && !any && !batch.length && <p className="m-0 py-2.5 pr-3 pl-12 text-sm text-mute">No threads yet</p>}
    </div>
    {picked && <div className="flex shrink-0 items-center gap-2 border-t-[0.5px] border-hair py-2 pr-3 pl-4.5">
      <span className="flex-1 text-sm text-mute tabular-nums">{chosen.length} selected</span>
      <Button size="sm" disabled={busy || !chosen.length} onClick={() => change({ threads: chosen, bulk: true })}>Settle {chosen.length || ''}</Button>
    </div>}
  </div>
}

const isFinished = (row: Row) => !row.thread.snoozedUntil && !['needs', 'working', 'review'].includes(markOf(row) ?? '')

const DAY = 86_400_000

function untilLabel(until: string): string {
  if (snoozeLabel(until) === 'Indefinitely') return 'Snoozed'
  const left = Date.parse(until) - Date.now()
  if (left < DAY) return `Until ${new Date(until).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  return `Until ${new Date(until).toLocaleDateString(undefined, left < 7 * DAY ? { weekday: 'short' } : { month: 'short', day: 'numeric' })}`
}

function sideOf(row: Row): { text: string; tone: string } {
  const mark = markOf(row)
  if (row.thread.snoozedUntil) return { text: untilLabel(row.thread.snoozedUntil), tone: 'text-mute-2' }
  if (mark === 'needs') return { text: 'Needs you', tone: 'text-wait' }
  if (mark === 'review') return { text: 'In review', tone: 'text-pass' }
  return { text: ago(row.thread.updatedAt), tone: 'text-mute-2' }
}

function Line({ thread, active, mark, muted, wrap = (link) => link, children }: { wrap?: (link: ReactElement) => ReactNode; thread: SourcedThread; active: boolean; mark?: ReactNode; muted?: boolean; children: ReactNode }) {
  return <div className={cn('group mx-1.5 flex overflow-clip h-[38px] shrink-0 items-center gap-1 rounded-lg pr-3 hover:bg-hover has-[a:focus-visible]:bg-hover phone:h-11 pointer-coarse:h-11', active && 'bg-picked hover:bg-picked')}>
    {wrap(<a href={threadRoute({ botId: thread.agentId, threadId: thread.id })} data-thread-id={thread.id} aria-current={active ? 'page' : undefined} className={cn('flex h-full min-w-0 flex-1 items-center gap-2.5 pl-3 text-sm text-ink no-underline outline-none', muted && 'text-body', active && 'font-medium')}>
      <span className="grid size-5 shrink-0 place-items-center">{mark}</span>
      <ThreadTitle thread={thread} />
      <PlaceMark place={thread.place} />
    </a>)}
    {children}
  </div>
}

function ThreadLine({ row, active, enlarged, onSettle, busy, disabled }: { busy: boolean; enlarged: boolean; onSettle?: () => void; disabled: boolean; row: Row; active: boolean }) {
  const { thread } = row
  const settle = running(thread, busyNow(thread.id)) ? undefined : onSettle
  const always = !!settle && isFinished(row)
  const side = sideOf(row)
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const { copy, feedback } = useCopy('Link copied')
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: () => setRenaming(true) })
    else rename.reset()
  }
  if (renaming) return <div className={cn(ROW, 'hover:bg-transparent')}>
    <RenameField title={thread.title} draft={rename.variables} error={rename.isError ? 'Couldn’t rename this thread. Try again.' : undefined} onDone={done} />
  </div>
  const wrap = (anchor: ReactElement) => <ThreadMenu thread={thread} disabled={disabled} onRename={() => setRenaming(true)} onSettle={settle} onCopy={() => void copy(`${location.origin}${withBase(threadRoute({ botId: thread.agentId, threadId: thread.id }))}`)} moreClass={cn(ON_HOVER, 'pointer-coarse:hidden')}>{anchor}</ThreadMenu>
  return <Line thread={thread} active={active} wrap={wrap} mark={thread.snoozedUntil ? <I icon={Clock01Icon} size={17} className="text-mute-2" /> : <StatusMark mark={markOf(row) ?? 'done'} size={17} />}>
    {feedback}
    <span className={cn('ml-1.5 shrink-0 text-xs font-normal tabular-nums group-focus-within:hidden group-hover:hidden group-has-data-popup-open:hidden', side.tone, always && 'hidden', settle && 'pointer-coarse:hidden')}>{side.text}</span>
    <span className={cn(ON_HOVER, enlarged || thread.snoozedUntil ? 'pointer-coarse:flex' : 'pointer-coarse:hidden')}><SnoozeButton thread={thread} disabled={busy} /></span>
    {settle && <Button variant="secondary" size="xs" aria-label={`Settle ${shownTitle(thread.title)}`} disabled={disabled} onClick={settle} className={cn(TAP, !always && ON_HOVER, !always && 'pointer-coarse:flex')}>Settle</Button>}
  </Line>
}

function PickLine({ row, checked, disabled, onPick }: { row: Row; checked: boolean; disabled: boolean; onPick: () => void }) {
  return <label className={cn(ROW, disabled ? 'text-mute hover:bg-transparent' : 'cursor-pointer')}>
    <span className="grid size-5 shrink-0 place-items-center"><PickBox id={row.thread.id} checked={checked} disabled={disabled} onPick={onPick} /></span>
    <ThreadTitle thread={row.thread} />
    <span className={cn('shrink-0 text-xs tabular-nums', sideOf(row).tone)}>{sideOf(row).text}</span>
  </label>
}

function SettledLine({ thread, active, disabled, onReopen }: { thread: SourcedThread; active: boolean; disabled: boolean; onReopen: () => void }) {
  return <Line thread={thread} active={active} muted>
    <span className="ml-1.5 shrink-0 text-xs text-mute-2 tabular-nums group-focus-within:hidden group-hover:hidden pointer-coarse:hidden">{ago(thread.updatedAt)}</span>
    <Button variant="secondary" size="xs" aria-label={`Reopen ${shownTitle(thread.title)}`} disabled={disabled} onClick={onReopen} className={cn(TAP, ON_HOVER, 'pointer-coarse:flex')}>Reopen</Button>
  </Line>
}
