import type { ComponentProps, ReactNode } from 'react'
import { Dot } from '@/components/status'
import { cn } from '@/lib/utils'

export const SIDEBAR_WIDTH = 'w-[260px]'

export function UnreadDot({ size = 8, className }: { size?: 8 | 12; className?: string }) {
  return <Dot tone="unread" size={size} role="img" aria-label="Unread" className={cn(size === 12 && 'shadow-[0_0_0_2px_var(--sidebar)] phone:shadow-[0_0_0_2px_var(--canvas)]', className)} />
}

export function ConvoRow({ face, name, unread = false, active = false, className, ...props }: ComponentProps<'a'> & { face: ReactNode; name: ReactNode; unread?: boolean; active?: boolean }) {
  return <a {...props} aria-current={active ? 'page' : undefined} data-unread={unread || undefined}
    className={cn('relative flex min-h-[50px] min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm phone:min-h-[68px] phone:gap-3.5 phone:py-3 phone:text-base text-ink no-underline focus-visible:underline focus-visible:underline-offset-4', className)}>
    <span className="grid size-8 shrink-0 place-items-center phone:size-10">{face}</span>
    <span className={cn('min-w-0 flex-1 truncate font-medium', !unread && 'pointer-fine:group-hover/bot:mask-r-from-[calc(100%-36px)] pointer-fine:group-hover/bot:mask-r-to-[calc(100%-18px)] pointer-fine:group-focus-within/bot:mask-r-from-[calc(100%-36px)] pointer-fine:group-focus-within/bot:mask-r-to-[calc(100%-18px)]')}>{name}</span>
    {unread && <UnreadDot className="ml-auto pointer-fine:group-hover/bot:invisible pointer-fine:group-focus-within/bot:invisible" />}
  </a>
}
