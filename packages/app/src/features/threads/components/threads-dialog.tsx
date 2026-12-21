import { ThreadViewport } from './thread-viewport'
import { useState } from 'react'
import { Checkbox } from '@base-ui/react/checkbox'
import { Archive02Icon, ArrowRight01Icon, Clock01Icon, Message01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Face } from '@/components/bot-face'
import { useBots } from '@/db/bots'
import { I } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { ListDialog, ListGroup, ListNote } from '@/features/threads/components/list-dialog'
import { PlaceMark } from '@/components/place-icon'
import { ErrorNote } from '@/components/error-note'
import { threadRoute } from '@/config/paths'
import { settlementTarget } from '@/db/settle'
import { useListedThreads, useRenameThread } from '@/db/threads'
import { groupsOf, markOf, shownTitle, sideThreads, type Row } from '@/features/threads/thread-row'
import { THREAD_ICONS, ThreadTitle, SnoozeButton, membersOf, RenameField, RowFaces, StatusIcon, ThreadMenu, useRows } from '@/features/threads/components/thread-list'
import { memberOf, type SourcedThread } from '@/lib/places'
import { useOwner, usePeople } from '@/db/people'
import { ago, personName } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { SettledInPlace, useInPlace, useSettleActions } from '@/features/threads/components/settle-actions'
import { useCopy } from '@/components/copy-button'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'
import { SwipeAction } from '@/features/threads/components/swipe-action'

const LIST_ROW = 'flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-normal text-ink no-underline outline-none hover:bg-hover focus-visible:bg-hover phone:h-12 phone:rounded-none phone:px-3.5 phone:text-[16px]'
const LIFTED = 'pointer-coarse:data-popup-open:scale-[.96] pointer-coarse:data-popup-open:bg-card pointer-coarse:data-popup-open:shadow-menu'
const ROW = cn(LIST_ROW, 'h-auto min-h-9 gap-2 py-1 phone:h-auto phone:min-h-12 phone:[&_[data-blank]]:hidden', LIFTED)

const CARD = 'flex flex-col gap-1 phone:gap-0 phone:overflow-hidden phone:rounded-lg phone:border-[0.5px] phone:border-hair phone:bg-card phone:[&>*+*]:shadow-[inset_0_1px_0_var(--hair)]'

const ACTION = 'phone:text-ink phone:hover:bg-hover'

export function ThreadsDialog({ botId, title = 'Threads', onClose }: { botId?: string; title?: string; onClose: () => void }) {
  const bot = useBots().data?.find((each) => each.id === botId)
  const [folded, setFolded] = useState<string[]>(['Snoozed', 'Settled'])
  const fold = (label: string) => ({
    collapsed: folded.includes(label),
    onToggle: () => setFolded((labels) => labels.includes(label) ? labels.filter((each) => each !== label) : [...labels, label]),
  })
  const [picked, setPicked] = useState<string[] | null>(null)
  const phone = useMedia(PHONE)
  const ours = (threads: SourcedThread[]) => botId ? threads.filter((thread) => memberOf({ thread, botId })) : threads
  const open = useListedThreads({ mine: false })
  const archived = useListedThreads({ mine: false, archived: true })
  const rows = useRows(ours(sideThreads(open.data ?? [])))
  const loaded = open.data && archived.data
  const { busy, saving, batch, blocked, change, reopen, feedback, settled, failedPicks } = useSettleActions({
    phoneList: phone, agentId: botId, open: open.data && ours(open.data), archived: archived.data && ours(archived.data),
    onChange: ({ failed }) => setPicked(failed.length ? failed.map((thread) => thread.id) : null),
  })
  const chosen = rows.filter(row => picked?.includes(row.thread.id) && !blocked.has(row.thread.id)).map(row => row.thread)
  const kept = useInPlace({ rows, idOf: (row) => row.thread.id, settled, saving })
  const represented = new Set([...batch.map(thread => thread.id), ...kept.rows.map(row => row.thread.id)])
  const gone = ours(sideThreads(archived.data ?? [])).filter(thread => !represented.has(thread.id))
  const groups = groupsOf({ rows: kept.rows })
  const snoozed = kept.rows.filter(({ thread }) => thread.snoozedUntil)
  const retrying = failedPicks.length > 0 && chosen.length === failedPicks.length && chosen.every((thread) => failedPicks.includes(thread.id))
  const settledRow = (thread: SourcedThread) => <SettledRow key={thread.id} thread={thread} failed={blocked.has(thread.id)} disabled={busy} onReopen={() => reopen([thread])} />
  const live = (items: Row[]) => items.filter((row) => !kept.settling(row))
  const finished = live(groups.find(group => group.label === 'Finished')?.rows ?? []).filter(row => !blocked.has(row.thread.id))
  const pick = (id: string) => !busy && picked && setPicked(picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id])
  const rowOf = (row: Row) => {
    if (kept.settling(row)) return <SettledInPlace anchored key={row.thread.id} thread={row.thread} className={cn(ROW, 'py-0 pr-1.5 phone:pr-1')} disabled={busy} onReopen={() => reopen([row.thread])} expires={kept.expires(row)} />
    if (picked) return <PickRow key={row.thread.id} row={row} disabled={busy || blocked.has(row.thread.id)} checked={!blocked.has(row.thread.id) && picked.includes(row.thread.id)} onPick={() => pick(row.thread.id)} />
    return <DialogRow key={row.thread.id} row={row} busy={busy} disabled={busy || blocked.has(row.thread.id)} onSettle={settlementTarget(row.thread, botId) ? () => change({ threads: [row.thread] }) : undefined} />
  }
  const renderRows = (items: Row[]) => <div className={CARD}>{items.map(rowOf)}</div>
  const tools = <Button variant="ghost" size="sm" disabled={busy || (!picked && !rows.length)} aria-busy={busy} aria-label={busy ? 'Updating threads' : undefined} onClick={() => setPicked(picked ? null : [])}
    className={cn('w-16', picked && 'font-semibold', !busy && !picked && !rows.length && 'invisible')}>
    <span className={busy ? 'invisible' : undefined}>{picked ? 'Done' : 'Select'}</span>
    {busy && <Spinner className="absolute" />}
  </Button>
  return <ListDialog label="Threads" icon={botId && <span className="grid size-6 shrink-0">{bot && <Face bot={bot} size={24} />}</span>} title={title} count={open.data ? String(live(kept.rows).length) : undefined} reserveCount tools={tools} onClose={onClose}>
    <ThreadViewport ids={kept.rows.map(row => row.thread.id)}>
      {feedback}
      {botId && !picked && <MainChatLink botId={botId} />}
      {open.isPending && <div role="status" aria-label="Loading threads" className="shrink-0">
        <div className="flex h-9 items-center phone:h-11"><span className="h-3 w-24 rounded bg-soft" /></div>
        {[0, 1, 2].map(key => <div key={key} className={LIST_ROW}><span className="h-3 w-2/3 rounded bg-soft" /></div>)}
      </div>}
      {open.isError && <LoadError onRetry={() => void open.refetch()} />}
      {groups.map((group) => <ListGroup key={group.label} label={group.label} icon={THREAD_ICONS[group.label]} count={live(group.rows).length} {...fold(group.label)} action={!picked && group.label === 'Finished' && finished.length > 0 && <Button variant="quiet" size="sm" disabled={busy} onClick={() => change({ threads: finished.map((row) => row.thread), bulk: true })}>{finished.length === 1 ? 'Settle 1' : `Settle all ${finished.length}`}{!phone && ' finished'}</Button>}>
        {renderRows(group.rows)}
      </ListGroup>)}
      {snoozed.length > 0 && <ListGroup label="Snoozed" count={live(snoozed).length} icon={<I icon={Clock01Icon} size={17} className="text-mute" />} {...fold('Snoozed')}>
        {renderRows(snoozed)}
      </ListGroup>}
      {archived.isPending && (open.isPending ? <span role="status" className="sr-only">Loading settled threads…</span>
        : <div role="status" aria-label="Loading settled threads" className="flex h-9 shrink-0 items-center phone:h-11"><span className="h-3 w-24 rounded bg-soft" /></div>)}
      {archived.isError && <LoadError settled onRetry={() => void archived.refetch()} />}
      {gone.length > 0 && <ListGroup label="Settled" count={gone.length} icon={<I icon={Archive02Icon} size={17} className="text-mute" />} {...fold('Settled')}><div className={CARD}>{gone.map(settledRow)}</div></ListGroup>}
      {loaded && !kept.rows.length && !gone.length && !batch.length && <ListNote>No threads yet.</ListNote>}
      {picked && !retrying && <div className="sticky bottom-0 mt-auto flex items-center gap-2 bg-card pt-3 pl-2.5 phone:-mx-4 phone:bg-sidebar phone:px-4 phone:pb-3 phone:shadow-[inset_0_0.5px_0_var(--hair)]">
        <span className="flex-1 text-sm text-mute phone:hidden">{chosen.length} selected</span>
        <Button variant="secondary" disabled={busy} onClick={() => setPicked(null)} className="phone:flex-1 phone:text-[16px]">Cancel</Button>
        <Button disabled={busy || !chosen.length} onClick={() => change({ threads: chosen, bulk: true })} className="phone:flex-1 phone:text-[16px]">Settle {chosen.length || ''}</Button>
      </div>}
    </ThreadViewport>
  </ListDialog>
}

function MainChatLink({ botId }: { botId: string }) {
  // A scrollable list can delay :active until the touch ends.
  const [pressed, setPressed] = useState(false)
  const release = () => setPressed(false)
  return <a data-row href={threadRoute({ botId, threadId: botId })}
    onTouchStart={() => setPressed(true)} onTouchMove={release} onTouchCancel={release} onTouchEnd={release}
    className={cn(LIST_ROW, 'phone:gap-2 phone:rounded-lg phone:px-1 phone:font-medium phone:leading-[23px] phone:active:bg-picked phone:focus-visible:bg-picked', pressed && 'phone:bg-picked')}>
    <I icon={Message01Icon} size={16} className="phone:-mx-px phone:size-[19px] phone:text-mute" />
    Main chat
    <I icon={ArrowRight01Icon} size={15} className="hidden -mr-0.5 ml-auto text-mute phone:block" />
  </a>
}

function useStarter(thread: SourcedThread, shown: boolean): string | null {
  const me = useOwner()
  const people = usePeople().data
  if (!shown || !thread.startedBy || thread.startedBy === me) return null
  return people?.find((person) => person.email === thread.startedBy)?.name ?? personName(thread.startedBy)
}

function LoadError({ settled, onRetry }: { settled?: boolean; onRetry: () => void }) {
  return <div className="flex items-center gap-2">
    <ErrorNote message={settled ? 'Couldn’t load settled threads.' : 'Couldn’t load threads.'} />
    <Button variant="link" onClick={onRetry}>Try again</Button>
  </div>
}

function DialogRow({ row, busy, disabled, onSettle }: { row: Row; busy: boolean; disabled: boolean; onSettle?: () => void }) {
  const { thread } = row
  const starter = useStarter(thread, true)
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const { copy, copied, feedback } = useCopy('Link copied')
  const href = threadRoute({ botId: thread.agentId, threadId: thread.id })
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: () => setRenaming(true) })
    else rename.reset()
  }
  if (renaming) return <div className={ROW}>
    <RenameField title={thread.title} draft={rename.variables} error={rename.isError ? 'Couldn’t rename this thread. Try again.' : undefined} onDone={done} />
  </div>
  const content = <div className="flex items-center pr-1">
    <ThreadMenu thread={thread} disabled={disabled} onRename={() => setRenaming(true)} onSettle={onSettle} onCopy={() => void copy(`${location.origin}${withBase(href)}`)}>
      <a data-row data-thread-id={thread.id} href={href} className={cn(ROW, 'min-w-0 flex-1 pr-1 phone:pr-0')}>
        <ThreadTitle thread={thread} />
        {thread.place && <span className="hidden phone:flex"><PlaceMark place={thread.place} /></span>}
        {copied ? feedback : <span className="flex max-w-[48%] shrink-0 phone:hidden items-center gap-1.5 text-xs text-mute tabular-nums">
          {starter && <span className="truncate">{starter}</span>}
          <PlaceMark place={thread.place} />
          <RowFaces ids={membersOf(thread)} />
          <time dateTime={thread.updatedAt} className="min-w-7 shrink-0 text-right">{ago(thread.updatedAt)}<span className="hidden phone:inline"> ago</span></time>
        </span>}
      </a>
    </ThreadMenu>
    <SnoozeButton thread={thread} disabled={busy} />
    {onSettle && <Button variant="ghost" size="icon" className="hidden phone:inline-flex phone:w-16" aria-label={`Settle ${shownTitle(thread.title)}`} title="Settle" disabled={disabled} onClick={onSettle}>
      <I icon={Tick02Icon} size={19} className="size-[19px]" />
    </Button>}
    {!copied && feedback}
  </div>
  return onSettle ? <SwipeAction disabled={disabled} label="Settle" tone="bg-pass" onAction={onSettle}>{content}</SwipeAction> : content
}

function PickRow({ row, checked, disabled, onPick }: { row: Row; disabled: boolean; checked: boolean; onPick: () => void }) {
  return <label className={cn(ROW, 'cursor-pointer phone:[&>:first-child]:order-none')}>
    <Checkbox.Root disabled={disabled} data-pick={row.thread.id} checked={checked} onCheckedChange={onPick} className="grid size-4 shrink-0 place-items-center rounded-[4px] border border-mid bg-card p-0 data-checked:border-ink data-checked:bg-ink phone:size-[22px] phone:rounded-md phone:border-[1.5px] phone:data-checked:border-primary phone:data-checked:bg-primary">
      <Checkbox.Indicator className="flex text-card phone:text-primary-foreground"><I icon={Tick02Icon} size={11} className="phone:size-3.5" /></Checkbox.Indicator>
    </Checkbox.Root>
    <StatusIcon status={markOf(row)} />
    <ThreadTitle thread={row.thread} />
    <PlaceMark place={row.thread.place} />
    <time dateTime={row.thread.updatedAt} className="shrink-0 text-xs text-mute tabular-nums">{ago(row.thread.updatedAt)}</time>
  </label>
}

function SettledRow({ thread, failed, disabled, onReopen }: { failed: boolean; thread: SourcedThread; disabled: boolean; onReopen: () => void }) {
  const starter = useStarter(thread, true)
  const row = <div className={cn(ROW, 'pr-1.5 has-[a:focus-visible]:bg-hover phone:pr-3.5 phone:py-0.5 phone:[&>:first-child]:order-none')}>
    <a data-row href={threadRoute({ botId: thread.agentId, threadId: thread.id })} className="flex min-w-0 flex-1 items-center gap-2 text-ink no-underline outline-none phone:min-h-11">
      <span className="min-w-0 flex-1 truncate phone:leading-[23px]">{shownTitle(thread.title)}</span>
      {starter && <span className="max-w-[35%] truncate text-xs text-mute phone:hidden">{starter}</span>}
      <PlaceMark place={thread.place} />
      <span className="contents phone:hidden"><RowFaces ids={membersOf(thread)} /></span>
    </a>
    {!failed && <Button size="sm" tint variant="secondary" aria-label={`Reopen ${shownTitle(thread.title)}`} data-thread-id={thread.id} disabled={disabled} onClick={onReopen}>Reopen</Button>}
  </div>
  return <SwipeAction disabled={disabled || failed} label="Reopen" tone="bg-primary" onAction={onReopen}>{row}</SwipeAction>
}
