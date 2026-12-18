import { type ReactElement, type SyntheticEvent } from 'react'
import { toast } from 'sonner'
import { agentPath } from '@/config/paths'
import { navigate, useOpen, usePath } from '@/lib/router'
import { useSnooze } from '@/features/threads/api/threads'
import { AlarmClockOffIcon, Clock01Icon, Link01Icon, MoreHorizontalIcon, PencilEdit02Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogFoot, DialogTitle } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Face, FaceStack } from '@/components/agent-face'
import { I } from '@/components/kit'
import { Feedback } from '@/components/feedback'
import { clusterSpots, rowStatus, shownTitle, type Row, type RowStatus } from '@/features/threads/sidebar'
import type { SourcedThread } from '@/lib/places'
import { useAgents } from '@/lib/queries/agents'
import { busyNow, useLiveVersion } from '@/lib/thread-live'
import { StatusMark } from '@/components/status-mark'
import { cn } from '@/lib/utils'

export function useRows(threads: SourcedThread[]): Row[] {
  useLiveVersion()
  return threads.map((thread) => ({ thread, status: rowStatus({ thread, working: busyNow(thread.id) }) }))
}

export function openThreadId(path: string): string | undefined {
  const match = /^\/agents\/[^/]+\/threads\/([^/]+)/.exec(path)
  return match ? decodeURIComponent(match[1]) : undefined
}

const CLUSTER = { 24: { box: 'size-6', badge: 'size-3 text-[7px]' }, 32: { box: 'size-8', badge: 'size-4 text-[9px]' }, 36: { box: 'size-9', badge: 'size-[18px] text-[9px]' }, 40: { box: 'size-10', badge: 'size-5 text-[10px]' } }


export function StatusIcon({ status }: { status: RowStatus }) {
  return <StatusMark mark={status} size={14} />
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
    {shown.map((agent, index) => <span key={agent.id} className={cn('absolute flex', index > 0 && 'z-[1] rounded-full bg-card shadow-[0_0_0_1.5px_var(--card)]')} style={{ left: spots[index].left, top: spots[index].top }}><Face agent={agent} size={spots[index].size} snug /></span>)}
    {more && <span className={cn('absolute grid place-items-center rounded-full bg-mid font-medium text-ink tabular-nums shadow-[0_0_0_1.5px_var(--card)]', 'z-[2]', look.badge)} style={{ left: more.left, top: more.top }}>+{faced.length - 1}</span>}
  </span>
}

export function RowFaces({ ids }: { ids: string[] }) {
  const agents = useAgents().data ?? []
  const faced = ids.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])
  return <FaceStack overlap size={16} max={4} label={faced.map((agent) => agent.name).join(', ')} faces={faced.map((agent) => ({ key: agent.id, name: agent.name, face: <Face agent={agent} size={16} /> }))} />
}

export const LIFTED = 'pointer-coarse:transition-[scale,box-shadow,background-color] pointer-coarse:data-popup-open:scale-[.96] pointer-coarse:data-popup-open:bg-card pointer-coarse:data-popup-open:shadow-menu'

export function membersOf(thread: Pick<SourcedThread, 'lead' | 'members'>): string[] {
  return [thread.lead, ...thread.members.filter((id) => id !== thread.lead)]
}

function stop(event: SyntheticEvent) {
  event.stopPropagation()
}

export function RenameField({ title, draft, error, onDone, className }: { title: string; draft?: string; error?: string; onDone: (title: string | null) => void; className?: string }) {
  const finish = (value: string) => onDone(value.trim() && value.trim() !== title ? value.trim().slice(0, 80) : null)
  const phone = useMedia(PHONE)
  if (phone) return <>
    <span className="contents" onPointerDown={stop} onTouchStart={stop} onMouseDown={stop} onClick={stop} onContextMenu={stop}><Dialog size="confirm" label="Rename thread" className="thread-surface phone:rounded-xl phone:[&_[data-slot=dialog-footer]_button]:rounded-lg!" onClose={() => onDone(null)}>
      <form className="flex flex-col" onSubmit={(event) => {
        event.preventDefault()
        finish((event.currentTarget.elements.namedItem('title') as HTMLInputElement).value)
      }}>
        <div className="flex flex-col gap-3 px-5 pt-5 pb-2"><DialogTitle className="text-base font-semibold">Rename thread</DialogTitle>
          <Input autoFocus name="title" defaultValue={draft ?? title} aria-invalid={!!error} aria-label="Thread name" maxLength={80} className="h-11 text-base" onFocus={(event) => event.currentTarget.select()} />
          <Feedback error={error} message={error} /></div>
        <DialogFoot><Button type="button" variant="secondary" onClick={() => onDone(null)}>Cancel</Button><Button type="submit">Save</Button></DialogFoot>
      </form>
    </Dialog></span>
  </>
  return <>
    <Input autoFocus defaultValue={draft ?? title} aria-invalid={!!error} aria-label="Thread name" maxLength={80} className={cn('h-7 min-w-0 flex-1 px-1.5 text-sm', className)}
    onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.preventDefault()}
    onBlur={(event) => finish(event.currentTarget.value)}
    onKeyDown={(event) => {
      if (event.key === 'Enter') { event.preventDefault(); finish(event.currentTarget.value) }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onDone(null) }
    }} />
    <Feedback error={error} message={error} />
  </>
}

export const THREAD_ICONS = {
  'Needs you': <StatusMark mark="needs" size={17} label="" className="text-wait" />,
  'In review': <StatusMark mark="review" size={17} label="" className="text-pass" />,
  Working: <StatusMark mark="working" size={17} label="" still className="text-unread" />,
  Finished: <StatusMark mark="done" size={17} label="" className="text-mute" />,
}

export function ThreadTitle({ thread }: { thread: SourcedThread }) {
  const progress = thread.progress
  const step = progress?.state === 'working' && progress.steps.find((each) => !each.done)
  const links = progress?.links.map((link) => [link.label, link.state].filter(Boolean).join(' ')).join(' · ')
  const problem = (thread.status === 'failed' && 'Failed') || (thread.status === 'stopped' && 'Stopped')
  const summary = thread.snoozedUntil ? snoozeLabel(thread.snoozedUntil) : problem || progress?.waitingOn || (step && step.text) || links || thread.preview
  return <span className="flex min-w-0 flex-1 flex-col">
    <span className={cn('truncate font-normal phone:leading-[23px]', !thread.snoozedUntil && 'phone:font-medium')}>{shownTitle(thread.title)}</span>
    {summary && <span className="truncate text-xs text-body phone:hidden">{summary}</span>}
  </span>
}

const INDEFINITE = '9999-12-31T23:59:59.000Z'

export function snoozeLabel(until: string) {
  return until === INDEFINITE ? 'Indefinitely' : new Date(until).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function SnoozeButton({ thread, disabled }: { thread: SourcedThread; disabled: boolean }) {
  const change = useSnooze(thread)
  const current = openThreadId(usePath()) === thread.id
  const dialog = useOpen()
  const toastError = () => toast.error('Couldn’t change snooze. Try again.')
  const save = (until: string | null) => change.mutate(until, {
    onError: toastError,
    onSuccess: () => {
      if (until && current) {
        const keep = dialog?.startsWith('threads') ? `?open=${encodeURIComponent(dialog)}` : ''
        navigate(agentPath({ agentId: thread.agentId }) + keep, true)
      }
      toast(until ? 'Snoozed · ' + snoozeLabel(until) : 'Back in Threads', { action: { label: 'Undo', onClick: () => change.mutate(thread.snoozedUntil ?? null, { onError: toastError }) } })
    },
  })
  const morning = (days: number) => {
    const date = new Date()
    date.setDate(date.getDate() + days)
    date.setHours(9, 0, 0, 0)
    return date.toISOString()
  }
  if (thread.snoozedUntil) return <Button type="button" variant="ghost" size="sm" className="text-ink phone:size-11 phone:px-0" disabled={disabled || change.isPending} onClick={() => save(null)}>
    <span className="phone:sr-only">Unsnooze</span><I icon={AlarmClockOffIcon} size={18} className="hidden phone:block phone:size-[18px]" />
  </Button>
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button type="button" variant="bare" disabled={disabled || change.isPending} aria-label={`Snooze ${shownTitle(thread.title)}`} className="grid size-7 shrink-0 place-items-center rounded-md text-mute hover:bg-hover hover:text-ink focus-visible:bg-hover aria-expanded:bg-hover phone:size-11 phone:rounded-lg" />}><I icon={Clock01Icon} size={16} className="phone:size-[18px]" /></DropdownMenuTrigger>
    <DropdownMenuContent anchored align="end" className="max-h-(--available-height) overflow-y-auto phone:rounded-lg phone:[&>[role=menuitem]]:rounded-md">
      <div className="px-2 py-1.5 text-xs text-mute">Snooze until</div>
      <DropdownMenuItem onClick={() => save(new Date(Date.now() + 3600000).toISOString())}>In 1 hour</DropdownMenuItem>
      <DropdownMenuItem onClick={() => save(morning(1))}>Tomorrow at 9 AM</DropdownMenuItem>
      <DropdownMenuItem onClick={() => save(morning(8 - (new Date().getDay() || 7)))}>Next Monday at 9 AM</DropdownMenuItem>
      <DropdownMenuItem onClick={() => save(INDEFINITE)}>Indefinitely</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

export function ThreadMenu({ thread, onRename, onSettle, onCopy, disabled, children }: { thread: SourcedThread; onRename: () => void; onSettle: () => void; onCopy: () => void; disabled: boolean; children: ReactElement }) {
  const menu = <>
    <DropdownMenuItem onClick={onRename}><I icon={PencilEdit02Icon} size={16} />Rename</DropdownMenuItem>
    <DropdownMenuItem disabled={disabled} onClick={onSettle}><I icon={Tick02Icon} size={16} />Settle</DropdownMenuItem>
    <DropdownMenuItem onClick={onCopy}><I icon={Link01Icon} size={16} />Copy link</DropdownMenuItem>
  </>
  return <div className="flex min-w-0 flex-1 items-center pr-1 phone:pr-0">
    <LongPressMenu menu={menu}>{children}</LongPressMenu>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" data-thread-menu aria-label={`More options for ${shownTitle(thread.title)}`} title="More" className="focus-visible:bg-hover" />}><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
    </DropdownMenu>
  </div>
}
