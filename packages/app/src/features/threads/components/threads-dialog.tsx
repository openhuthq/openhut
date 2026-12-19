import { useState } from 'react'
import { Checkbox } from '@base-ui/react/checkbox'
import { Archive02Icon, ArrowRight01Icon, Clock01Icon, Message01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Face } from '@/components/agent-face'
import { useAgents } from '@/lib/queries/agents'
import { I, TINT } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { LIST_ROW, ListDialog, ListGroup, ListNote } from '@/components/list-dialog'
import { PlaceMark } from '@/components/place-icon'
import { ErrorNote } from '@/components/error-note'
import { threadRoute } from '@/config/paths'
import { useListedThreads, useRenameThread } from '@/features/threads/api/threads'
import { groupsOf, markOf, shownTitle, sideThreads, type Row } from '@/features/threads/sidebar'
import { THREAD_ICONS, ThreadTitle, SnoozeButton, LIFTED, membersOf, RenameField, RowFaces, StatusIcon, ThreadMenu, useRows } from '@/features/threads/components/thread-list'
import { memberOf, type SourcedThread } from '@/lib/places'
import { useOwner, usePeople } from '@/lib/queries/people'
import { ago, personName } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { SettledInPlace, useInPlace, useSettleActions } from '@/features/threads/components/settle-actions'
import { useCopy } from '@/components/copy-button'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'
import { SwipeAction } from '@/components/swipe-action'

const ROW = cn(LIST_ROW, 'h-auto min-h-9 gap-2 py-1 phone:h-auto phone:min-h-12 phone:[&_[data-blank]]:hidden', LIFTED)

const CARD = 'flex flex-col gap-1 phone:gap-0 phone:overflow-hidden phone:rounded-lg phone:border-[0.5px] phone:border-hair phone:bg-card phone:[&>*+*]:shadow-[inset_0_1px_0_var(--hair)]'

const ACTION = 'phone:text-ink phone:hover:bg-hover'

export function ThreadsDialog({ agentId, title = 'Threads', onClose }: { agentId?: string; title?: string; onClose: () => void }) {
  const agent = useAgents().data?.find((each) => each.id === agentId)
  const [folded, setFolded] = useState<string[]>(['Snoozed', 'Settled'])
  const fold = (label: string) => ({
    collapsed: folded.includes(label),
    onToggle: () => setFolded((labels) => labels.includes(label) ? labels.filter((each) => each !== label) : [...labels, label]),
  })
  const [picked, setPicked] = useState<string[] | null>(null)
  const phone = useMedia(PHONE)
  const ours = (threads: SourcedThread[]) => agentId ? threads.filter((thread) => memberOf({ thread, agentId })) : threads
  const open = useListedThreads({ mine: false })
  const archived = useListedThreads({ mine: false, archived: true })
  const rows = useRows(ours(sideThreads(open.data ?? [])))
  const gone = ours(sideThreads(archived.data ?? []))
  const loaded = open.data && archived.data
  const chosen = rows.filter((row) => picked?.includes(row.thread.id)).map((row) => row.thread)
  const { busy, blocked, change, reopen, feedback, settled, failedPicks } = useSettleActions({
    phoneList: phone, agentId, open: open.data, archived: archived.data,
    onChange: ({ failed }) => setPicked(failed.length ? failed.map((thread) => thread.id) : null),
  })
  const kept = useInPlace({ rows, idOf: (row) => row.thread.id, settled })
  const groups = groupsOf({ rows: kept.rows })
  const snoozed = kept.rows.filter(({ thread }) => thread.snoozedUntil)
  const retrying = failedPicks.length > 0 && chosen.length === failedPicks.length && chosen.every((thread) => failedPicks.includes(thread.id))
  const settledRow = (thread: SourcedThread) => <SettledRow key={thread.id} thread={thread} failed={blocked.has(thread.id)} disabled={busy} onReopen={() => reopen([thread])} />
  const live = (items: Row[]) => items.filter((row) => !kept.settling(row))
  const pick = (id: string) => !busy && picked && setPicked(picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id])
  const rowOf = (row: Row) => {
    if (kept.settling(row)) return <SettledInPlace key={row.thread.id} thread={row.thread} className={cn(ROW, 'pr-1.5 phone:pr-3.5')} disabled={busy} onReopen={() => reopen([row.thread])} onGone={kept.leave} />
    if (picked) return <PickRow key={row.thread.id} row={row} checked={picked.includes(row.thread.id)} onPick={() => pick(row.thread.id)} />
    return <DialogRow key={row.thread.id} row={row} disabled={busy || blocked.has(row.thread.id)} onSettle={() => change({ threads: [row.thread] })} />
  }
  const renderRows = (items: Row[]) => <div className={CARD}>{items.map(rowOf)}</div>
  const tools = <Button type="button" variant="bare" disabled={busy} onClick={() => setPicked(picked ? null : [])} className={cn('h-8 rounded-md px-2 text-sm font-normal text-ink hover:bg-hover phone:h-11 phone:text-[16px]', ACTION, picked && 'font-semibold')}>{picked ? 'Done' : 'Select'}</Button>
  return <ListDialog label="Threads" icon={agent && <Face agent={agent} size={24} />} title={title} count={rows.length ? String(rows.length) : undefined} tools={rows.length > 0 && tools} onClose={onClose}>
    {feedback}
    {agentId && !picked && <MainChatLink agentId={agentId} />}
    {open.isPending && <ListNote>Loading threads…</ListNote>}
    {open.isError && <LoadError onRetry={() => void open.refetch()} />}
    {groups.map((group) => <ListGroup key={group.label} label={group.label} icon={THREAD_ICONS[group.label]} count={group.rows.length} {...fold(group.label)} action={!picked && group.label === 'Finished' && live(group.rows).length > 0 && <Button type="button" disabled={busy} variant="bare" onClick={() => change({ threads: live(group.rows).map((row) => row.thread), bulk: true })} className={cn('h-7 rounded-md px-1.5 text-xs font-normal text-mute hover:bg-hover hover:text-ink phone:h-11 phone:text-[13px]', ACTION)}>{live(group.rows).length === 1 ? 'Settle 1' : `Settle all ${live(group.rows).length}`}{!phone && ' finished'}</Button>}>
      {renderRows(group.rows)}
    </ListGroup>)}
    {snoozed.length > 0 && <ListGroup label="Snoozed" count={snoozed.length} icon={<I icon={Clock01Icon} size={17} className="text-mute" />} {...fold('Snoozed')}>
      {renderRows(snoozed)}
    </ListGroup>}
    {archived.isPending && <ListNote>Loading settled threads…</ListNote>}
    {archived.isError && <LoadError settled onRetry={() => void archived.refetch()} />}
    {gone.length > 0 && <ListGroup label="Settled" count={gone.length} icon={<I icon={Archive02Icon} size={17} className="text-mute" />} {...fold('Settled')}><div className={CARD}>{gone.map(settledRow)}</div></ListGroup>}
    {loaded && !rows.length && !gone.length && <ListNote>No threads yet.</ListNote>}
    {picked && !retrying && <div className="sticky bottom-0 mt-auto flex items-center gap-2 bg-card pt-3 pl-2.5 phone:-mx-4 phone:bg-sidebar phone:px-4 phone:pb-3 phone:shadow-[inset_0_0.5px_0_var(--hair)]">
      <span className="flex-1 text-sm text-mute phone:hidden">{chosen.length} selected</span>
      <Button type="button" variant="secondary" disabled={busy} onClick={() => setPicked(null)} className="phone:h-11 phone:flex-1 phone:text-[16px]">Cancel</Button>
      <Button type="button" disabled={busy || !chosen.length} onClick={() => change({ threads: chosen, bulk: true })} className="phone:h-11 phone:flex-1 phone:text-[16px]">Settle {chosen.length || ''}</Button>
    </div>}
  </ListDialog>
}

function MainChatLink({ agentId }: { agentId: string }) {
  // A scrollable list can delay :active until the touch ends.
  const [pressed, setPressed] = useState(false)
  const release = () => setPressed(false)
  return <a data-row href={threadRoute({ agentId, threadId: agentId })}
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
    <Button type="button" variant="link" className="shrink-0 phone:h-11" onClick={onRetry}>Try again</Button>
  </div>
}

function DialogRow({ row, disabled, onSettle }: { row: Row; disabled: boolean; onSettle: () => void }) {
  const { thread } = row
  const starter = useStarter(thread, true)
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const { copy, copied, feedback } = useCopy('Link copied')
  const href = threadRoute({ agentId: thread.agentId, threadId: thread.id })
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
    <SnoozeButton thread={thread} disabled={disabled} />
    <Button type="button" variant="ghost" size="icon" className="hidden phone:inline-flex focus-visible:bg-hover" aria-label={`Settle ${shownTitle(thread.title)}`} title="Settle" disabled={disabled} onClick={onSettle}>
      <I icon={Tick02Icon} size={19} className="size-[19px]" />
    </Button>
    {!copied && feedback}
  </div>
  return disabled ? content : <SwipeAction label="Settle" tone="bg-pass" onAction={onSettle}>{content}</SwipeAction>
}

function PickRow({ row, checked, onPick }: { row: Row; checked: boolean; onPick: () => void }) {
  return <label className={cn(ROW, 'cursor-pointer phone:[&>:first-child]:order-none')}>
    <Checkbox.Root data-pick={row.thread.id} checked={checked} onCheckedChange={onPick} className="grid size-4 shrink-0 place-items-center rounded-[4px] border border-mid bg-card p-0 data-checked:border-ink data-checked:bg-ink phone:size-[22px] phone:rounded-md phone:border-[1.5px] phone:data-checked:border-primary phone:data-checked:bg-primary">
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
    <a data-row href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} className="flex min-w-0 flex-1 items-center gap-2 text-ink no-underline outline-none phone:min-h-11">
      <span className="min-w-0 flex-1 truncate phone:leading-[23px]">{shownTitle(thread.title)}</span>
      {starter && <span className="max-w-[35%] truncate text-xs text-mute phone:hidden">{starter}</span>}
      <PlaceMark place={thread.place} />
      <span className="contents phone:hidden"><RowFaces ids={membersOf(thread)} /></span>
    </a>
    {!failed && <Button type="button" variant="secondary" size="sm" aria-label={`Reopen ${shownTitle(thread.title)}`} className={cn(TINT, 'focus-visible:underline')} data-thread-id={thread.id} disabled={disabled} onClick={onReopen}>Reopen</Button>}
  </div>
  return failed ? row : <SwipeAction label="Reopen" tone="bg-primary" onAction={onReopen}>{row}</SwipeAction>
}
