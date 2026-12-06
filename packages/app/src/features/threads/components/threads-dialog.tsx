import { useState } from 'react'
import { TINT } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { LIST_ROW, ListDialog, ListGroup, ListNote } from '@/components/list-dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorNote } from '@/components/error-note'
import { threadRoute } from '@/config/paths'
import { useArchiveThread, useListedThreads, useRenameThread, useUnarchiveThread } from '@/features/threads/api/threads'
import { groupsOf, shownTitle, sideThreads, type Row } from '@/features/threads/sidebar'
import { LIFTED, membersOf, RenameField, RowFaces, StatusIcon, ThreadMenu, useArchiveWithUndo, useRows } from '@/features/threads/components/thread-list'
import { memberOf, type SourcedThread } from '@/lib/places'
import { useOwner, usePeople } from '@/lib/queries/people'
import { ago, personName } from '@/lib/format'
import { toastError, toastUndo } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { SwipeAction } from '@/components/swipe-action'

const ROW = cn(LIST_ROW, 'gap-2 phone:[&_[data-blank]]:hidden phone:[&>:first-child]:order-last', LIFTED)

const CARD = 'flex flex-col gap-1 phone:gap-0 phone:overflow-hidden phone:rounded-2xl phone:bg-card dark:phone:bg-raised/75 phone:[&>*+*]:shadow-[inset_0_1px_0_var(--hair)]'

export function ThreadsDialog({ agentId, title = 'Threads', onClose }: { agentId?: string; title?: string; onClose: () => void }) {
  const [scope, setScope] = useState(agentId ? 'everyone' : 'mine')
  const [query, setQuery] = useState('')
  const found = (thread: SourcedThread) => shownTitle(thread.title).toLowerCase().includes(query.trim().toLowerCase())
  const ours = (threads: SourcedThread[]) => (agentId ? threads.filter((thread) => memberOf({ thread, agentId })) : threads).filter(found)
  const mine = scope === 'mine'
  const open = useListedThreads({ mine })
  const archived = useListedThreads({ mine, archived: true })
  const rows = useRows(ours(sideThreads(open.data ?? [])))
  const groups = groupsOf({ rows })
  const gone = ours(sideThreads(archived.data ?? []))
  const loaded = open.data && archived.data
  return <ListDialog label="Threads" title={title} count={rows.length ? String(rows.length) : undefined} query={query} onQuery={setQuery} onClose={onClose}
    tools={<ToggleGroup aria-label="Whose threads" value={scope} onPick={setScope}>
      <ToggleGroupItem value="mine">Mine</ToggleGroupItem>
      <ToggleGroupItem value="everyone">Everyone</ToggleGroupItem>
    </ToggleGroup>}>
    <ErrorNote message={open.error?.message} />
    {groups.map((group) => <ListGroup key={group.label} label={group.label}><div className={CARD}>{group.rows.map((row) => <DialogRow key={row.thread.id} row={row} who={!mine} />)}</div></ListGroup>)}
    {gone.length > 0 && <ListGroup label="Archived"><div className={CARD}>{gone.map((thread) => <ArchivedRow key={thread.id} thread={thread} who={!mine} />)}</div></ListGroup>}
    {loaded && !groups.length && !gone.length && <ListNote>{query.trim() ? 'No threads match.' : 'No threads yet.'}</ListNote>}
  </ListDialog>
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
    <a data-row href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} className={ROW}>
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
  return <SwipeAction label="Unarchive" tone="bg-hue-blue" onAction={restore}><div className={cn(ROW, 'pr-1.5 has-[a:focus-visible]:bg-hover phone:pr-3.5 phone:[&>:first-child]:order-none')}>
    <a data-row href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} className="flex min-w-0 flex-1 items-center gap-2 text-ink no-underline outline-none">
      <StatusIcon status={null} />
      <span className="min-w-0 flex-1 truncate">{shownTitle(thread.title)}</span>
      {starter && <span className="shrink-0 text-[12px] text-mute">{starter}</span>}
      <RowFaces ids={membersOf(thread)} />
    </a>
    <Button type="button" variant="secondary" size="sm" className={TINT} disabled={unarchive.isPending} onClick={restore}>Unarchive</Button>
  </div></SwipeAction>
}
