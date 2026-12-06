import type { ReactNode } from 'react'
import { Hut } from '@/components/hut'
import { EmptyArt, type EmptyKind } from '@/components/empty-art'
import type { Mood } from '@/lib/hut'
import { cn } from '@/lib/utils'

export function EmptyState({ title, line, action, art, inline, mood = 'looking', className }: { title?: string; line: ReactNode; action?: ReactNode; art?: EmptyKind; inline?: boolean; mood?: Mood; className?: string }) {
  if (art) return <div data-slot="empty-state" className={cn('flex flex-1 flex-col items-center justify-center gap-1.5 px-6 pb-10 text-center phone:flex-none phone:justify-start phone:pt-16', className)}>
    <EmptyArt kind={art} className="mb-2 h-28 w-40" />
    {title && <b className="text-[15px] font-semibold text-ink">{title}</b>}
    <p className="m-0 max-w-[480px] text-[13px]/[1.5] text-pretty text-mute">{line}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
  if (inline) return <div data-slot="empty-state" className={cn('flex items-center gap-2.5 px-2 py-1.5', className)}>
    <Hut mood={mood} className="size-6" />
    <p className="m-0 min-w-0 flex-1 text-[13px]/[18px] text-pretty text-mute">{line}</p>
    {action}
  </div>
  return <div data-slot="empty-state" className={cn('flex flex-col items-center gap-3 px-6 py-10 text-center', className)}>
    <Hut mood={mood} className="size-12" />
    <p className="m-0 max-w-[360px] text-[14px]/[1.5] text-balance text-body">{line}</p>
    {action}
  </div>
}
