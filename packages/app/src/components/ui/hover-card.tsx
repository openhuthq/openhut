import type { ReactElement, ReactNode } from 'react'
import { PreviewCard } from '@base-ui/react/preview-card'
import { cn } from '@/lib/utils'

export function HoverCard({ card, side = 'bottom', className, children, ...trigger }: { card: ReactNode; side?: 'bottom' | 'right'; className?: string; children: ReactElement<Record<string, unknown>> } & Record<string, unknown>) {
  return <PreviewCard.Root>
    <PreviewCard.Trigger {...trigger} delay={500} closeDelay={100} render={children} />
    <PreviewCard.Portal>
      <PreviewCard.Positioner className="z-50" side={side} sideOffset={6}>
        <PreviewCard.Popup className={cn('flex w-[288px] flex-col gap-2.5 rounded-xl border border-hair bg-card px-4 py-3.5 shadow-pop outline-none', className)}>{card}</PreviewCard.Popup>
      </PreviewCard.Positioner>
    </PreviewCard.Portal>
  </PreviewCard.Root>
}
