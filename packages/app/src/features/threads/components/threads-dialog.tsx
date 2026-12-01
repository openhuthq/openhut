import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorNote } from '@/components/error-note'
import { threadRoute } from '@/config/paths'
import { useListedThreads, useUnarchiveThread } from '@/features/threads/api/threads'
import { groupsOf, sideThreads, type Row } from '@/features/threads/sidebar'
import { membersOf, StatusPill, ThreadFaces, useRows } from '@/features/threads/components/thread-list'
import type { SourcedThread } from '@/lib/places'
import { useOwner, usePeople } from '@/lib/queries/people'
import { ago, personName } from '@/lib/format'
import { toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { useMoreBelow } from '@/lib/more-below'

const ROW = 'flex h-11 w-full shrink-0 items-center gap-3 rounded-[10px] px-2.5 text-left text-[14px] text-ink no-underline hover:bg-hover'

export function ThreadsDialog({ onClose }: { onClose: () => void }) {
  const [scope, setScope] = useState('mine')
  const mine = scope === 'mine'
  const open = useListedThreads({ mine })
  const archived = useListedThreads({ mine, archived: true })
  const rows = useRows(sideThreads(open.data ?? []))
  const list = useMoreBelow<HTMLDivElement>()
  const groups = groupsOf({ rows })
  const gone = sideThreads(archived.data ?? [])
  return <Dialog label="Threads" onClose={onClose} className="mt-[96px] mb-auto flex h-fit max-h-[min(600px,calc(100vh-128px))] w-[min(568px,calc(100vw-32px))] flex-col rounded-xl border border-hair p-0">
    <div className="flex h-14 shrink-0 items-center justify-between px-5">
      <h2 className="m-0 text-[16px] font-semibold">Threads</h2>
      <ToggleGroup aria-label="Whose threads" value={scope} onPick={setScope}>
        <ToggleGroupItem value="mine">Mine</ToggleGroupItem>
        <ToggleGroupItem value="everyone">Everyone</ToggleGroupItem>
      </ToggleGroup>
    </div>
    <div ref={list.ref} className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-3', list.more && 'fade-b')}>
      <ErrorNote message={open.error?.message} />
      {groups.map((group) => <Group key={group.label} label={group.label}>{group.rows.map((row) => <DialogRow key={row.thread.id} row={row} who={!mine} />)}</Group>)}
      {gone.length > 0 && <Group label="Archived">{gone.map((thread) => <ArchivedRow key={thread.id} thread={thread} who={!mine} />)}</Group>}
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
  return <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} className={ROW}>
    <span className="flex w-10 shrink-0 justify-center"><ThreadFaces ids={membersOf(thread)} /></span>
    <span className={cn('min-w-0 flex-1 truncate', status === 'needs' || status === 'done' ? 'font-semibold' : 'font-normal')}>{thread.title}</span>
    <span className="flex shrink-0 items-center gap-2 text-[12.5px] text-mute tabular-nums">
      {starter && <span>{starter}</span>}
      {status ? <StatusPill status={status} /> : <time dateTime={thread.updatedAt}>{ago(thread.updatedAt)}</time>}
    </span>
  </a>
}

function ArchivedRow({ thread, who }: { thread: SourcedThread; who: boolean }) {
  const unarchive = useUnarchiveThread(thread)
  const starter = useStarter(thread, who)
  return <div className={cn(ROW, 'pr-1.5')}>
    <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} className="flex min-w-0 flex-1 items-center gap-3 text-ink no-underline">
      <span className="flex w-10 shrink-0 justify-center"><ThreadFaces ids={membersOf(thread)} /></span>
      <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      {starter && <span className="shrink-0 text-[12.5px] text-mute">{starter}</span>}
    </a>
    <Button type="button" variant="secondary" size="sm" disabled={unarchive.isPending} onClick={() => unarchive.mutate(undefined, { onError: toastError })}>Unarchive</Button>
  </div>
}
