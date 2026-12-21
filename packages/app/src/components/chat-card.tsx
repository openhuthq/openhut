import type { ReactNode } from 'react'
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

export type CardTone = 'needs' | 'done' | 'info' | 'failed'

const TILE: Record<CardTone, string> = {
  needs: 'bg-tone-amber-subtle text-tone-amber',
  done: 'bg-tone-green-subtle text-tone-green',
  info: 'bg-soft text-ink',
  failed: 'bg-tone-red-subtle text-tone-red',
}

const LINE: Record<CardTone, string> = { needs: 'text-tone-amber', done: 'text-tone-green', info: 'text-mute', failed: 'text-tone-red' }
const DOT: Record<CardTone, string> = { needs: 'bg-amber', done: 'bg-tone-green', info: 'bg-mute-2', failed: 'bg-tone-red' }

const SHELL = 'flex w-full max-w-[560px] min-w-0 flex-col overflow-hidden rounded-lg border border-hair bg-card text-ink'

export function ChatCard({ className, render, ...props }: useRender.ComponentProps<'div'>) {
  return useRender({ defaultTagName: 'div', props: mergeProps<'div'>({ className: cn(SHELL, className) }, props), render })
}

export function CardHead({ icon, media, tone = 'info', title, status, aside, opens }: { icon?: ReactNode; media?: ReactNode; tone?: CardTone; title: ReactNode; status?: ReactNode; aside?: ReactNode; opens?: boolean }) {
  return <div data-card-head className="card-head flex min-w-0 items-center gap-3 px-3.5 py-3">
    {media}
    {icon && <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', TILE[tone])}>{icon}</span>}
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-sm font-medium text-ink">{title}</span>
      {status && <span className={cn('flex min-w-0 items-center gap-1.5 text-xs font-medium', LINE[tone])}>{tone !== 'info' && <span className={cn('size-1.5 shrink-0 rounded-full', DOT[tone])} />}<span className="truncate">{status}</span></span>}
    </span>
    {aside}
    {opens && <I icon={ArrowRight01Icon} size={16} className="shrink-0 text-mute" />}
  </div>
}

export function CardBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex min-w-0 flex-col gap-3 px-3.5 pb-3.5 text-sm', className)}>{children}</div>
}

export function CardFoot({ quiet, children }: { quiet?: ReactNode; children?: ReactNode }) {
  return <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-hair px-3.5 py-2.5">
    {quiet && <span className="flex min-w-0 items-center gap-3 text-caption text-mute">{quiet}</span>}
    <span className="ml-auto flex flex-wrap items-center justify-end gap-2">{children}</span>
  </div>
}


export function Fields({ children }: { children: ReactNode }) {
  return <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">{children}</dl>
}

export function FieldRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <><dt className="text-mute">{label}</dt><dd className="m-0 min-w-0 text-ink [overflow-wrap:anywhere]">{children}</dd></>
}
