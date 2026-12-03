import { useState, type ReactNode } from 'react'
import { TINT } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorNote } from '@/components/error-note'
import { threadRoute } from '@/config/paths'
import { useArchiveThread, useListedThreads, useRenameThread, useUnarchiveThread } from '@/features/threads/api/threads'
import { groupsOf, shownTitle, sideThreads, type Row } from '@/features/threads/sidebar'
import { LIFTED, membersOf, RenameField, RowFaces, StatusIcon, ThreadMenu, useArchiveWithUndo, useRows } from '@/features/threads/components/thread-list'
import type { SourcedThread } from '@/lib/places'
import { useOwner, usePeople } from '@/lib/queries/people'
import { ago, personName } from '@/lib/format'
import { toastError, toastUndo } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { SwipeAction } from '@/components/swipe-action'
import { useMoreBelow } from '@/lib/more-below'
import { PHONE, useMedia } from '@/lib/media'

const ROW = cn('flex h-9 w-full shrink-0 items-center gap-2 rounded-lg px-2.5 text-left text-[14px] text-ink no-underline hover:bg-hover phone:h-12 phone:rounded-none phone:px-3.5 phone:text-[16px] phone:[&_[data-blank]]:hidden phone:[&>:first-child]:order-last', LIFTED)

const CARD = 'phone:overflow-hidden phone:rounded-2xl phone:bg-card dark:phone:bg-raised/75 phone:[&>*+*]:shadow-[inset_0_1px_0_var(--hair)]'

export function ThreadsDialog({ onClose }: { onClose: () => void }) {
  const [scope, setScope] = useState('mine')
  const phone = useMedia(PHONE)
  const mine = scope === 'mine'
  const open = useListedThreads({ mine })
  const archived = useListedThreads({ mine, archived: true })
  const rows = useRows(sideThreads(open.data ?? []))
  const list = useMoreBelow<HTMLDivElement>()
  const groups = groupsOf({ rows })
  const gone = sideThreads(archived.data ?? [])
  return <Dialog label="Threads" onClose={onClose} className="mt-[96px] mb-auto flex h-fit max-h-[min(600px,calc(100vh-128px))] w-[min(568px,calc(100vw-32px))] flex-col rounded-xl border border-hair p-0 phone:bg-sidebar">
    <div className="flex h-14 shrink-0 items-center justify-between px-5 phone:px-4">
      <h2 className="m-0 text-[16px] font-semibold phone:text-[22px]/[28px]">Threads</h2>
      {!phone && <ToggleGroup aria-label="Whose threads" value={scope} onPick={setScope}>
        <ToggleGroupItem value="mine">Mine</ToggleGroupItem>
        <ToggleGroupItem value="everyone">Everyone</ToggleGroupItem>
      </ToggleGroup>}
      {phone && <Button type="button" variant="bare" className="h-11 px-0 text-[16px] font-semibold text-hue-blue" onClick={onClose}>Done</Button>}
    </div>
    {phone && <div className="shrink-0 px-4 pb-2"><ToggleGroup aria-label="Whose threads" variant="segmented" value={scope} onPick={setScope} className="grid w-full grid-cols-2">
      <ToggleGroupItem value="mine" className="justify-center">Mine</ToggleGroupItem>
      <ToggleGroupItem value="everyone" className="justify-center">Everyone</ToggleGroupItem>
    </ToggleGroup></div>}
    <div ref={list.ref} className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-3 phone:px-4', list.more && 'fade-b')}>
      <ErrorNote message={open.error?.message} />
      {groups.map((group) => <Group key={group.label} label={group.label}><div className={CARD}>{group.rows.map((row) => <DialogRow key={row.thread.id} row={row} who={!mine} />)}</div></Group>)}
      {gone.length > 0 && <Group label="Archived"><div className={CARD}>{gone.map((thread) => <ArchivedRow key={thread.id} thread={thread} who={!mine} />)}</div></Group>}
      {open.data && archived.data && !groups.length && !gone.length && <p className="m-0 px-2.5 py-3 text-[14px] text-mute">No threads yet.</p>}
    </div>
  </Dialog>
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return <section aria-label={label} className="flex flex-col [&+&]:mt-2">
    <h3 className="m-0 flex h-7 items-center px-2.5 text-[12px] font-normal text-mute">{label}</h3>
    {children}
  </section>
}

function useStarter(thread: SourcedThread, shown: boolean): string | null {
  const me = useOwner()
  const people = usePeople().data
  if (!shown || !thread.startedBy || thread.startedBy === me) return null
  return people?.find((person) => person.email === thread.startedBy)?.name ?? personName(thread.startedBy)
}

function DialogRow({ row, who }: { row: Row; who: boolean }) {
  const { thread, status } = row
  const starter = useStarter(thread, who)
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const archive = useArchiveWithUndo(thread)
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: toastError })
  }
  return <SwipeAction label="Archive" onAction={archive.run}><ThreadMenu thread={thread} onRename={() => setRenaming(true)} onArchive={archive.run}>
    <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} className={ROW}>
      <StatusIcon status={status} />
      {renaming ? <RenameField title={thread.title} onDone={done} /> : <span className="min-w-0 flex-1 truncate font-normal">{shownTitle(thread.title)}</span>}
      <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-mute tabular-nums">
        {starter && <span className="mr-1">{starter}</span>}
        <RowFaces ids={membersOf(thread)} />
        <time dateTime={thread.updatedAt} className="min-w-7 text-right">{ago(thread.updatedAt)}<span className="hidden phone:inline"> ago</span></time>
      </span>
    </a>
  </ThreadMenu></SwipeAction>
}

function ArchivedRow({ thread, who }: { thread: SourcedThread; who: boolean }) {
  const unarchive = useUnarchiveThread(thread)
  const archive = useArchiveThread(thread)
  const starter = useStarter(thread, who)
  const restore = () => void unarchive.mutateAsync(undefined).then(() => toastUndo({ title: `Unarchived ${shownTitle(thread.title)}`, onUndo: () => void archive.mutateAsync(undefined).catch(toastError) }), toastError)
  return <SwipeAction label="Unarchive" tone="bg-hue-blue" onAction={restore}><div className={cn(ROW, 'pr-1.5 phone:pr-3.5 phone:[&>:first-child]:order-none')}>
    <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} className="flex min-w-0 flex-1 items-center gap-2 text-ink no-underline">
      <StatusIcon status={null} />
      <span className="min-w-0 flex-1 truncate">{shownTitle(thread.title)}</span>
      {starter && <span className="shrink-0 text-[12px] text-mute">{starter}</span>}
      <RowFaces ids={membersOf(thread)} />
    </a>
    <Button type="button" variant="secondary" size="sm" className={TINT} disabled={unarchive.isPending} onClick={restore}>Unarchive</Button>
  </div></SwipeAction>
}
