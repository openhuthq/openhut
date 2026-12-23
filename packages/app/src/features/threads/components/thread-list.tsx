import { type ReactElement, type SyntheticEvent } from 'react'
import { Checkbox } from '@base-ui/react/checkbox'
import { toast } from 'sonner'
import { botPath } from '@/config/paths'
import { navigate, useOpen, usePath } from '@/lib/router'
import { useSnooze } from '@/db/threads'
import { AlarmClockOffIcon, Clock01Icon, Link01Icon, MoreHorizontalIcon, PencilEdit02Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogFoot, DialogTitle } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Face, FaceStack } from '@/components/bot-face'
import { I } from '@/components/ui/icon'
import { Feedback } from '@/components/feedback'
import { clusterSpots, rowStatus, shownTitle, type Row, type RowStatus } from '@/features/threads/thread-row'
import type { SourcedThread } from '@/lib/places'
import { useBots } from '@/db/bots'
import { busyNow, useLiveVersion } from '@/db/presence'
import { StatusMark } from '@/components/status-mark'
import { cn } from '@/lib/utils'

export function useRows(threads: SourcedThread[]): Row[] {
  useLiveVersion()
  return threads.map((thread) => ({ thread, status: rowStatus({ thread, working: busyNow(thread.id) }) }))
}

function openThreadId(path: string): string | undefined {
  const match = /^\/bots\/[^/]+\/threads\/([^/]+)/.exec(path)
  return match ? decodeURIComponent(match[1]) : undefined
}

const CLUSTER = { 24: { box: 'size-6', badge: 'size-3 text-[7px]' }, 32: { box: 'size-8', badge: 'size-4 text-[9px]' }, 36: { box: 'size-9', badge: 'size-[18px] text-[9px]' }, 40: { box: 'size-10', badge: 'size-5 text-[10px]' } }


export function StatusIcon({ status }: { status: RowStatus }) {
  return <StatusMark mark={status} size={14} />
}

export function ThreadFaces({ ids, size = 24 }: { ids: string[]; size?: 24 | 32 | 36 | 40 }) {
  const bots = useBots().data ?? []
  const faced = ids.flatMap((id) => bots.find((bot) => bot.id === id) ?? [])
  const look = CLUSTER[size]
  const spots = clusterSpots({ count: faced.length, box: size })
  const shown = faced.length > 2 ? faced.slice(0, 1) : faced
  const more = faced.length > 2 && spots[1]
  const names = faced.map((bot, index) => index === 0 && faced.length > 1 ? `${bot.name} (leads)` : bot.name).join(', ')
  return <span role="img" aria-label={names} title={names} className={cn('relative block shrink-0', look.box)}>
    {shown.map((bot, index) => <span key={bot.id} className={cn('absolute flex', index > 0 && 'z-[1] rounded-full bg-card shadow-[0_0_0_1.5px_var(--card)]')} style={{ left: spots[index].left, top: spots[index].top }}><Face bot={bot} size={spots[index].size} snug /></span>)}
    {more && <span className={cn('absolute grid place-items-center rounded-full bg-mid font-medium text-ink tabular-nums shadow-[0_0_0_1.5px_var(--card)]', 'z-[2]', look.badge)} style={{ left: more.left, top: more.top }}>+{faced.length - 1}</span>}
  </span>
}

export function RowFaces({ ids }: { ids: string[] }) {
  const bots = useBots().data ?? []
  const faced = ids.flatMap((id) => bots.find((bot) => bot.id === id) ?? [])
  return <FaceStack overlap size={16} max={4} label={faced.map((bot) => bot.name).join(', ')} faces={faced.map((bot) => ({ key: bot.id, name: bot.name, face: <Face bot={bot} size={16} /> }))} />
}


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
        <DialogFoot><Button variant="secondary" onClick={() => onDone(null)}>Cancel</Button><Button type="submit">Save</Button></DialogFoot>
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
  'Needs you': <StatusMark mark="needs" size={17} label="" />,
  'In review': <StatusMark mark="review" size={17} label="" />,
  Working: <StatusMark mark="working" size={17} label="" />,
  Finished: <StatusMark mark="done" size={17} label="" />,
}

export function ThreadTitle({ thread }: { thread: SourcedThread }) {
  return <span className={cn('min-w-0 flex-1 truncate font-normal phone:leading-[23px]', !thread.snoozedUntil && 'phone:font-medium')}>{shownTitle(thread.title)}</span>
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
        navigate(botPath({ botId: thread.agentId }) + keep, true)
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
  if (thread.snoozedUntil) return <Button variant="ghost" size="sm" disabled={disabled || change.isPending} onClick={() => save(null)}>
    <span className="phone:sr-only">Unsnooze</span><I icon={AlarmClockOffIcon} size={18} className="hidden phone:block phone:size-[18px]" />
  </Button>
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" disabled={disabled || change.isPending} aria-label={`Snooze ${shownTitle(thread.title)}`} />}><I icon={Clock01Icon} size={16} className="phone:size-[18px]" /></DropdownMenuTrigger>
    <DropdownMenuContent anchored align="end" className="max-h-(--available-height) overflow-y-auto phone:rounded-lg phone:[&>[role=menuitem]]:rounded-md">
      <div className="px-2 py-1.5 text-xs text-mute">Snooze until</div>
      <DropdownMenuItem onClick={() => save(new Date(Date.now() + 3600000).toISOString())}>In 1 hour</DropdownMenuItem>
      <DropdownMenuItem onClick={() => save(morning(1))}>Tomorrow at 9 AM</DropdownMenuItem>
      <DropdownMenuItem onClick={() => save(morning(8 - (new Date().getDay() || 7)))}>Next Monday at 9 AM</DropdownMenuItem>
      <DropdownMenuItem onClick={() => save(INDEFINITE)}>Indefinitely</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

export function ThreadMenu({ thread, onRename, onSettle, onCopy, disabled, moreClass, children }: { moreClass?: string; thread: SourcedThread; onRename: () => void; onSettle?: () => void; onCopy: () => void; disabled: boolean; children: ReactElement }) {
  const menu = <>
    <DropdownMenuItem onClick={onRename}><I icon={PencilEdit02Icon} size={16} />Rename</DropdownMenuItem>
    {onSettle && <DropdownMenuItem disabled={disabled} onClick={onSettle}><I icon={Tick02Icon} size={16} />Settle</DropdownMenuItem>}
    <DropdownMenuItem onClick={onCopy}><I icon={Link01Icon} size={16} />Copy link</DropdownMenuItem>
  </>
  return <div className="flex min-w-0 flex-1 items-center self-stretch pr-1 phone:pr-0">
    <LongPressMenu cancelOnDrag menu={menu}>{children}</LongPressMenu>
    <span className={cn('flex', moreClass)}><DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" data-thread-menu aria-label={`More options for ${shownTitle(thread.title)}`} title="More" />}><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
    </DropdownMenu></span>
  </div>
}

export function PickBox({ id, checked, disabled, onPick }: { id: string; checked: boolean; disabled: boolean; onPick: () => void }) {
  return <Checkbox.Root disabled={disabled} data-pick={id} checked={checked} onCheckedChange={onPick} className="grid size-4 shrink-0 place-items-center rounded-[4px] border border-mid bg-card p-0 data-checked:border-ink data-checked:bg-ink phone:size-[22px] phone:rounded-md phone:border-[1.5px] phone:data-checked:border-primary phone:data-checked:bg-primary">
    <Checkbox.Indicator className="flex text-card phone:text-primary-foreground"><I icon={Tick02Icon} size={11} className="phone:size-3.5" /></Checkbox.Indicator>
  </Checkbox.Root>
}
