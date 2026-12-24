import { type SyntheticEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogFoot, DialogTitle } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { Face } from '@/components/bot-face'
import { Feedback } from '@/components/feedback'
import { clusterSpots } from '@/features/threads/thread-row'
import type { SourcedThread } from '@/lib/places'
import { useBots } from '@/db/bots'
import { cn } from '@/lib/utils'

const CLUSTER = { 24: { box: 'size-6', badge: 'size-3 text-[7px]' }, 32: { box: 'size-8', badge: 'size-4 text-[9px]' }, 36: { box: 'size-9', badge: 'size-[18px] text-[9px]' }, 40: { box: 'size-10', badge: 'size-5 text-[10px]' } }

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
