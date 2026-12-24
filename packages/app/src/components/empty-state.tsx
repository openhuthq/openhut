import type { ReactNode } from 'react'
import type { EmptyKind } from '@/components/empty-art'
import { CalmEmpty } from '@/components/calm-empty'
import { cn } from '@/lib/utils'

export function EmptyState({ title, line, action, art, inline, className }: { title?: string; line: ReactNode; action?: ReactNode; art?: EmptyKind; inline?: boolean; className?: string }) {
  if (art) return <div className={cn('flex flex-1 flex-col justify-center phone:flex-none phone:justify-start phone:pt-16', className)}><CalmEmpty title={title ?? ''} line={line} action={action} /></div>
  if (inline) return <div data-slot="empty-state" className={cn('flex items-center gap-2.5 px-2 py-1.5', className)}>
    <p className="m-0 min-w-0 flex-1 text-caption text-pretty text-mute">{line}</p>
    {action}
  </div>
  return <div data-slot="empty-state" className={cn('flex flex-col items-center gap-3 px-6 py-10 text-center', className)}>
    <p className="m-0 max-w-[360px] text-sm text-balance text-body">{line}</p>
    {action}
  </div>
}
