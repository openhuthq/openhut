import { useState, type ReactElement, type SyntheticEvent } from 'react'
import { AlertCircleIcon, StopCircleIcon, ArchiveIcon, CheckmarkCircle02Icon, DashedLineCircleIcon, Link01Icon, PencilEdit02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogFoot, DialogTitle } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { Tooltip } from '@/components/ui/tooltip'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Face } from '@/components/agent-face'
import { I } from '@/components/kit'
import { Busy, ConvoRow } from '@/components/sidebar-row'
import { agentPath, threadRoute } from '@/config/paths'
import { useArchiveThread, useListedThreads, useRenameThread, useUnarchiveThread } from '@/features/threads/api/threads'
import { clusterSpots, rowStatus, shownTitle, unread, sideThreads, type Row, type RowStatus } from '@/features/threads/sidebar'
import type { SourcedThread } from '@/lib/places'
import { useAgents } from '@/lib/queries/agents'
import { busyNow, useAgentsLive, useLiveVersion } from '@/lib/thread-live'
import { copyText } from '@/lib/clipboard'
import { navigate, usePath } from '@/lib/router'
import { toast, toastError, toastUndo } from '@/lib/toast'
import { Orb } from '@/components/orb'
import { cn } from '@/lib/utils'
import { SwipeAction } from '@/components/swipe-action'
import { hasDraft } from '@/features/threads/components/composer'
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
  failed: { label: 'Failed', className: 'text-fail bg-[color-mix(in_oklch,var(--fail)_14%,transparent)]' },
  stopped: { label: 'Stopped', className: 'text-mute bg-soft' },
  done: { label: 'Done', className: 'text-hue-green bg-[color-mix(in_oklch,var(--hue-green)_16%,transparent)]' },
}

const CLUSTER = { 24: { box: 'size-6', badge: 'size-3 text-[7px]' }, 32: { box: 'size-8', badge: 'size-4 text-[9px]' }, 36: { box: 'size-9', badge: 'size-[18px] text-[9px]' }, 40: { box: 'size-10', badge: 'size-5 text-[10px]' } }

const STATUS_ICON: Record<Exclude<RowStatus, null>, { icon: IconSvgElement; tone: string }> = {
  needs: { icon: AlertCircleIcon, tone: 'text-wait' },
  working: { icon: DashedLineCircleIcon, tone: 'text-hue-blue animate-spin [animation-duration:2.5s]' },
  failed: { icon: AlertCircleIcon, tone: 'text-fail' },
  stopped: { icon: StopCircleIcon, tone: 'text-mute' },
  done: { icon: CheckmarkCircle02Icon, tone: 'text-hue-green' },
}

export function StatusIcon({ status }: { status: RowStatus }) {
  if (!status) return <span aria-hidden data-blank className="size-3.5 shrink-0" />
  if (status === 'working') return <Tooltip label={PILL[status].label}><span role="img" aria-label={PILL[status].label} className="grid size-3.5 shrink-0 place-items-center"><Orb state="solving" size={14} /></span></Tooltip>
  const { icon, tone } = STATUS_ICON[status]
  return <Tooltip label={PILL[status].label}><span role="img" aria-label={PILL[status].label} className={cn('grid size-3.5 shrink-0 place-items-center', tone)}><I icon={icon} size={14} /></span></Tooltip>
}

export function ThreadFaces({ ids, size = 24 }: { ids: string[]; size?: 24 | 32 | 36 | 40 }) {
  const agents = useAgents().data ?? []
  const faced = ids.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])
  const look = CLUSTER[size]
  const spots = clusterSpots({ count: faced.length, box: size })
  const shown = faced.length > 2 ? faced.slice(0, 1) : faced
  const more = faced.length > 2 && spots[1]
  const names = faced.map((agent, index) => index === 0 && faced.length > 1 ? `${agent.name} (leads)` : agent.name).join(', ')
  return <span role="img" aria-label={names} title={names} className={cn('relative block shrink-0', look.box)}>
    {shown.map((agent, index) => <span key={agent.id} className={cn('absolute flex', index > 0 && 'z-[1] rounded-full bg-card shadow-[0_0_0_1.5px_var(--card)]')} style={{ left: spots[index].left, top: spots[index].top }}><Face agent={agent} size={spots[index].size} /></span>)}
    {more && <span className={cn('absolute grid place-items-center rounded-full bg-mid font-medium text-ink tabular-nums shadow-[0_0_0_1.5px_var(--card)]', 'z-[2]', look.badge)} style={{ left: more.left, top: more.top }}>+{faced.length - 1}</span>}
  </span>
}

export function RowFaces({ ids }: { ids: string[] }) {
  const agents = useAgents().data ?? []
  const faced = ids.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])
  const names = faced.map((agent) => agent.name).join(', ')
  return <span role="img" aria-label={names} title={names} className="flex shrink-0 items-center">
    {faced.slice(0, 3).map((agent, index) => <span key={agent.id} className={cn('relative flex', STACK[index], index > 0 && '-ml-1')}><Face agent={agent} size={16} /></span>)}
    {faced.length > 3 && <span className="ml-0.5 text-[12px] text-mute tabular-nums">+{faced.length - 3}</span>}
  </span>
}

export const LIFTED = 'pointer-coarse:transition-[scale,box-shadow,background-color] pointer-coarse:data-popup-open:scale-[.96] pointer-coarse:data-popup-open:bg-card pointer-coarse:data-popup-open:shadow-menu'

const STACK = ['z-[3]', 'z-[2]', 'z-[1]']

export function membersOf(thread: Pick<SourcedThread, 'lead' | 'members'>): string[] {
  return [thread.lead, ...thread.members.filter((id) => id !== thread.lead)]
}

function stop(event: SyntheticEvent) {
  event.stopPropagation()
}

export function RenameField({ title, onDone, className }: { title: string; onDone: (title: string | null) => void; className?: string }) {
  const finish = (value: string) => onDone(value.trim() && value.trim() !== title ? value.trim().slice(0, 80) : null)
  const phone = useMedia(PHONE)
  if (phone) return <>
    <span className="min-w-0 flex-1 truncate">{shownTitle(title)}</span>
    <span className="contents" onPointerDown={stop} onTouchStart={stop} onMouseDown={stop} onClick={stop} onContextMenu={stop}><Dialog size="confirm" label="Rename thread" onClose={() => onDone(null)}>
      <form className="flex flex-col" onSubmit={(event) => {
        event.preventDefault()
        finish((event.currentTarget.elements.namedItem('title') as HTMLInputElement).value)
      }}>
        <div className="flex flex-col gap-3 px-5 pt-5 pb-2"><DialogTitle className="text-[17px] font-semibold">Rename thread</DialogTitle>
          <Input autoFocus name="title" defaultValue={title} aria-label="Thread name" maxLength={80} className="h-11 text-[16px]" onFocus={(event) => event.currentTarget.select()} /></div>
        <DialogFoot><Button type="button" variant="secondary" onClick={() => onDone(null)}>Cancel</Button><Button type="submit" variant="primary">Save</Button></DialogFoot>
      </form>
    </Dialog></span>
  </>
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
    run: () => void archive.mutateAsync(undefined).then(() => {
      if (active) navigate(agentPath({ agentId: thread.agentId }))
      toastUndo({ title: `Archived ${shownTitle(thread.title)}`, onUndo: () => void unarchive.mutateAsync(undefined).catch(toastError) })
    }, toastError),
  }
}

export function ThreadMenu({ thread, onRename, onArchive, children }: { thread: SourcedThread; onRename: () => void; onArchive: () => void; children: ReactElement }) {
  const link = () => void copyText(`${location.origin}${threadRoute({ agentId: thread.agentId, threadId: thread.id })}`).then((copied) => copied && toast('Link copied'))
  return <LongPressMenu menu={<>
    <DropdownMenuItem onClick={onRename}><I icon={PencilEdit02Icon} size={16} />Rename</DropdownMenuItem>
    <DropdownMenuItem onClick={onArchive}><I icon={ArchiveIcon} size={16} />Archive</DropdownMenuItem>
    <DropdownMenuItem onClick={link}><I icon={Link01Icon} size={16} />Copy link</DropdownMenuItem>
  </>}>{children}</LongPressMenu>
}

export function ThreadRow({ row, active }: { row: Row; active: boolean }) {
  const { thread, status } = row
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const archive = useArchiveWithUndo(thread)
  const boards = useAgentsLive()
  const working = status === 'working'
  const step = [...boards.values()].flatMap((board) => board.threads).find((each) => each.id === thread.id && each.agent.step)?.agent.step
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: toastError })
  }
  const line = working ? step || 'Working' : <>{hasDraft(thread.id) && <span className="text-fail">Draft · </span>}{thread.preview || shownTitle(thread.title)}</>
  return <SwipeAction label="Archive" onAction={archive.run}><ThreadMenu thread={thread} onRename={() => setRenaming(true)} onArchive={archive.run}>
    <ConvoRow href={threadRoute({ agentId: thread.agentId, threadId: thread.id })} active={active} unread={!active && unread(thread)} loud={working} className={LIFTED}
      face={<Busy working={working}><ThreadFaces ids={membersOf(thread)} size={36} /></Busy>}
      name={renaming ? <RenameField title={thread.title} onDone={done} /> : shownTitle(thread.title)}
      line={line} />
  </ThreadMenu></SwipeAction>
}
