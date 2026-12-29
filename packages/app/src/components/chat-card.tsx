import type { ReactNode } from 'react'
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { ButtonRow } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

export type CardTone = 'needs' | 'done' | 'info' | 'failed'

const DOT: Record<CardTone, string> = { needs: 'bg-wait', done: 'bg-pass', info: 'bg-mute-2', failed: 'bg-fail' }

const SHELL = 'flex w-full max-w-[560px] min-w-0 flex-col overflow-hidden rounded-xl border border-hair bg-card text-ink'

export function ChatCard({ className, render, ref, ...props }: useRender.ComponentProps<'div'>) {
  return useRender({ defaultTagName: 'div', ref, props: mergeProps<'div'>({ className: cn(SHELL, className) }, props), render })
}

export function Tile({ children }: { children: ReactNode }) {
  return <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-soft text-xs font-semibold text-ink">{children}</span>
}

export function CardHead({ icon, tone = 'info', title, status, aside, opens }: { icon?: ReactNode; tone?: CardTone; title: ReactNode; status?: ReactNode; aside?: ReactNode; opens?: boolean }) {
  return <div data-card-head className="flex min-w-0 items-start gap-3 p-4">
    {icon && <Tile>{icon}</Tile>}
    <span className={cn('flex min-w-0 flex-1 flex-col justify-center gap-0.5 [overflow-wrap:anywhere]', icon && 'min-h-8')}>
      <span className="text-sm/5 font-medium text-ink [&_b]:font-medium [&_strong]:font-medium">{title}</span>
      {status && <span className="text-xs text-mute">{tone !== 'info' && <span className={cn('mr-1.5 inline-block size-1.5 rounded-full align-[1.5px]', DOT[tone])} />}{status}</span>}
    </span>
    {(aside || opens) && <span className="flex min-h-8 shrink-0 items-center gap-1">{aside}{opens && <I icon={ArrowRight01Icon} size={16} className="shrink-0 text-mute" />}</span>}
  </div>
}

export function CardBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('-mt-1 flex min-w-0 flex-col gap-3 px-4 pb-4 text-caption empty:hidden', className)}>{children}</div>
}

export function CardFoot({ children }: { children?: ReactNode }) {
  return <div className="px-4 pb-4 has-[>:empty]:hidden"><ButtonRow>{children}</ButtonRow></div>
}

export function Fields({ children }: { children: ReactNode }) {
  return <dl className="m-0 grid grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-caption">{children}</dl>
}

export function FieldRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <><dt className="text-mute">{label}</dt><dd className="m-0 min-w-0 text-ink [overflow-wrap:anywhere]">{children}</dd></>
}
