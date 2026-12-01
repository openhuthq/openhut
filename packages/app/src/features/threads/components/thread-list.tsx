import { useState, type MouseEvent, type ReactElement } from 'react'
import { ArchiveIcon, Link01Icon, PencilEdit02Icon, PlusSignIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip } from '@/components/ui/tooltip'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Face } from '@/components/agent-face'
import { HOVER, I, PICKED } from '@/components/kit'
import { agentPath, NEW_THREAD_PATH, threadRoute } from '@/config/paths'
import { useArchiveThread, useListedThreads, useRenameThread, useUnarchiveThread } from '@/features/threads/api/threads'
import { needsCount, rowStatus, shown, sideThreads, type Row, type RowStatus } from '@/features/threads/sidebar'
import type { SourcedThread } from '@/lib/places'
import { useAgents } from '@/lib/queries/agents'
import { busyNow, useLiveVersion } from '@/lib/thread-live'
import { copyText } from '@/lib/clipboard'
import { ago } from '@/lib/format'
import { navigate, open, usePath } from '@/lib/router'
import { toast, toastError, toastUndo } from '@/lib/toast'
import { cn } from '@/lib/utils'

export function useRows(threads: SourcedThread[]): Row[] {
  useLiveVersion()
  return threads.map((thread) => ({ thread, status: rowStatus({ thread, working: busyNow(thread.id) }) }))
}

export function useMyRows(): { rows: Row[]; loaded: boolean } {
  const threads = useListedThreads({ mine: true })
  return { rows: useRows(sideThreads(threads.data ?? [])), loaded: !!threads.data }
}

export function openThreadId(path: string): string | undefined {
  const match = /^\/agents\/[^/]+\/threads\/([^/]+)/.exec(path)
  return match ? decodeURIComponent(match[1]) : undefined
}

const PILL: Record<Exclude<RowStatus, null>, { label: string; className: string }> = {
  needs: { label: 'Needs you', className: 'text-wait bg-[color-mix(in_oklch,var(--wait)_16%,transparent)]' },
  working: { label: 'Working', className: 'text-hue-blue bg-[color-mix(in_oklch,var(--hue-blue)_16%,transparent)]' },
  done: { label: 'Done', className: 'text-hue-green bg-[color-mix(in_oklch,var(--hue-green)_16%,transparent)]' },
}

export function StatusPill({ status }: { status: Exclude<RowStatus, null> }) {
  const pill = PILL[status]
  return <span className={cn('inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[12px]/[16px] font-medium whitespace-nowrap', pill.className)}>
    {status === 'working'
      ? <i aria-hidden className="size-2.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
      : <i aria-hidden className="size-1.5 rounded-full bg-current" />}
    {pill.label}
  </span>
}

const STACK = ['z-[3]', 'z-[2]', 'z-[1]']

export function ThreadFaces({ ids, size = 30 }: { ids: string[]; size?: number }) {
  const agents = useAgents().data ?? []
  const faced = ids.flatMap((id) => agents.find((agent) => agent.id === id) ?? []).slice(0, 3)
  return <span className="flex shrink-0 items-center">
    {faced.map((agent, index) => <span key={agent.id} className={cn('relative flex', STACK[index], index > 0 && '-ml-4')}><Face agent={agent} size={size} label={agent.name} /></span>)}
  </span>
}

export function membersOf(thread: Pick<SourcedThread, 'lead' | 'members'>): string[] {
  return [thread.lead, ...thread.members.filter((id) => id !== thread.lead)]
}

export function RenameField({ title, onDone, className }: { title: string; onDone: (title: string | null) => void; className?: string }) {
  const finish = (value: string) => onDone(value.trim() && value.trim() !== title ? value.trim().slice(0, 80) : null)
  return <Input autoFocus defaultValue={title} aria-label="Thread name" maxLength={80} className={cn('h-7 min-w-0 flex-1 px-1.5 text-[14px]', className)}
    onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.preventDefault()}
    onBlur={(event) => finish(event.currentTarget.value)}
    onKeyDown={(event) => {
      if (event.key === 'Enter') { event.preventDefault(); finish(event.currentTarget.value) }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onDone(null) }
    }} />
}

export function useArchiveWithUndo(thread: SourcedThread) {
  const archive = useArchiveThread(thread)
  const unarchive = useUnarchiveThread(thread)
  const active = openThreadId(usePath()) === thread.id
  return {
    pending: archive.isPending,
    run: () => archive.mutate(undefined, {
      onSuccess: () => {
        if (active) navigate(agentPath({ agentId: thread.agentId }))
        toastUndo({ title: `Archived ${thread.title}`, onUndo: () => unarchive.mutate(undefined, { onError: toastError }) })
      },
      onError: toastError,
    }),
  }
}

function ThreadMenu({ thread, onRename, onArchive, children }: { thread: SourcedThread; onRename: () => void; onArchive: () => void; children: ReactElement }) {
  const link = () => void copyText(`${location.origin}${threadRoute({ agentId: thread.agentId, threadId: thread.id })}`).then((copied) => copied && toast('Link copied'))
  return <LongPressMenu menu={<>
    <DropdownMenuItem onClick={onRename}><I icon={PencilEdit02Icon} size={16} />Rename</DropdownMenuItem>
    <DropdownMenuItem onClick={onArchive}><I icon={ArchiveIcon} size={16} />Archive</DropdownMenuItem>
    <DropdownMenuItem onClick={link}><I icon={Link01Icon} size={16} />Copy link</DropdownMenuItem>
  </>}>{children}</LongPressMenu>
}

const ROW = 'group/thread relative flex h-10 w-full shrink-0 items-center gap-2.5 rounded-[10px] px-2 text-left text-inherit no-underline data-popup-open:bg-picked phone:rounded-2xl'

function SideRow({ row, active }: { row: Row; active: boolean }) {
  const { thread, status } = row
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const archive = useArchiveWithUndo(thread)
  const onArchive = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    archive.run()
  }
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: toastError })
  }
  const loud = status === 'needs' || status === 'done'
  return <ThreadMenu thread={thread} onRename={() => setRenaming(true)} onArchive={archive.run}>
    <a href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} aria-current={active ? 'page' : undefined} className={cn(ROW, HOVER, active && PICKED)}>
      <span className="flex w-14 shrink-0 justify-center"><ThreadFaces ids={membersOf(thread)} /></span>
      {renaming
        ? <RenameField title={thread.title} onDone={done} />
        : <span className={cn('min-w-0 flex-1 truncate text-[14px]/[20px] text-ink', loud ? 'font-semibold' : 'font-normal')}>{thread.title}</span>}
      {!renaming && <span className="flex shrink-0 items-center group-hover/thread:invisible group-focus-within/thread:invisible">
        {status ? <StatusPill status={status} /> : <time dateTime={thread.updatedAt} className="text-[12.5px] text-mute tabular-nums">{ago(thread.updatedAt)}</time>}
      </span>}
      {!renaming && <Tooltip label="Archive"><Button type="button" variant="bare" aria-label={`Archive ${thread.title}`} disabled={archive.pending} onClick={onArchive}
        className={cn('absolute top-1/2 right-0.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-mute opacity-0 transition-opacity hover:text-ink group-hover/thread:opacity-100 group-focus-within/thread:opacity-100', HOVER)}>
        <I icon={ArchiveIcon} size={16} />
      </Button></Tooltip>}
    </a>
  </ThreadMenu>
}

export function SidebarThreads() {
  const path = usePath()
  const { rows, loaded } = useMyRows()
  const picked = shown({ rows })
  const activeId = openThreadId(path)
  const drafting = path === NEW_THREAD_PATH
  return <section aria-label="Threads" className="mt-[14px] flex flex-col gap-0.5">
    <h3 className="m-0 mb-0.5 flex h-5 items-center justify-between pr-1 pl-[74px] text-[13px] font-medium text-mute">
      <Button type="button" variant="bare" aria-label="All threads" onClick={() => open('threads')} className="h-5 p-0 text-[13px] font-medium text-mute hover:text-ink">Threads</Button>
      <Tooltip label="New thread"><a href={NEW_THREAD_PATH} aria-label="New thread" className={cn('grid size-6 place-items-center rounded-md text-mute no-underline hover:text-ink', HOVER)}><I icon={PlusSignIcon} size={16} /></a></Tooltip>
    </h3>
    {drafting && <a href={NEW_THREAD_PATH} aria-current="page" className={cn(ROW, PICKED)}>
      <span className="flex w-14 shrink-0 justify-center"><span className="grid size-6 place-items-center rounded-[28%] border-[1.5px] border-dashed border-mute-2" /></span>
      <span className="min-w-0 flex-1 truncate text-[14px]/[20px] text-ink">New thread</span>
      <span className="text-[12.5px] text-mute">now</span>
    </a>}
    {picked.rows.map((row) => <SideRow key={row.thread.id} row={row} active={row.thread.id === activeId} />)}
    {loaded && !rows.length && !drafting && <p className="m-0 pt-0.5 pr-2 pb-2 pl-[74px] text-[13px]/[18px] text-mute">Threads with one or more agents show up here.</p>}
    {picked.more > 0 && <Button type="button" variant="bare" onClick={() => open('threads')} className="ml-[74px] h-8 w-fit justify-start px-0 text-[13px] font-normal text-mute hover:text-ink">Show all</Button>}
  </section>
}

export function useNeedsYou(): number {
  return needsCount(useMyRows().rows)
}
