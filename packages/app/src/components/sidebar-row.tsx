import type { ComponentProps, ReactNode } from 'react'
import { Dot, HOVER, PICKED } from '@/components/kit'
import { cn } from '@/lib/utils'

export const SIDEBAR_WIDTH = 'w-[290px]'

export function UnreadDot({ size = 8, className }: { size?: 8 | 12; className?: string }) {
  return <Dot tone="unread" size={size} role="img" aria-label="Unread" className={cn(size === 12 && 'shadow-[0_0_0_2px_var(--sidebar)]', className)} />
}

export function WorkingRing({ working, children }: { working: boolean; children: ReactNode }) {
  return <span className={cn('grid place-items-center rounded-full transition-[scale,box-shadow] duration-200', working && 'scale-[.82] shadow-[0_0_0_2px_var(--sidebar),0_0_0_3.5px_var(--unread)]')}>{children}</span>
}

export function ConvoRow({ face, name, line, mark, loud = false, unread = false, active = false, className, ...props }: ComponentProps<'a'> & { face: ReactNode; name: ReactNode; line: ReactNode; mark?: ReactNode; loud?: boolean; unread?: boolean; active?: boolean }) {
  return <a {...props} aria-current={active ? 'page' : undefined} data-unread={unread || undefined}
    className={cn('row group/row relative flex h-[53px] w-full shrink-0 items-center gap-2 rounded-[10px] pr-2.5 pl-[7px] text-left text-inherit no-underline data-popup-open:bg-picked', HOVER, active && PICKED, className)}>
    <span className="grid size-10 shrink-0 place-items-center">{face}</span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex h-5 min-w-0 items-center text-[14px]/[20px] text-ink">{typeof name === 'string' ? <span className="truncate">{name}</span> : name}</span>
      <span className={cn('truncate text-[13px]/[18px]', loud ? 'text-ink' : 'text-body')}>{line}</span>
    </span>
    {mark ?? (unread && <UnreadDot />)}
  </a>
}
