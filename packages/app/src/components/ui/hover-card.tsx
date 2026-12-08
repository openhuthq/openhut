import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { PreviewCard as PreviewCardPrimitive } from '@base-ui/react/preview-card'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

export function HoverCardRoot(props: PreviewCardPrimitive.Root.Props) {
  return <PreviewCardPrimitive.Root data-slot="hover-card" {...props} />
}

export function HoverCardTrigger(props: PreviewCardPrimitive.Trigger.Props) {
  return <PreviewCardPrimitive.Trigger data-slot="hover-card-trigger" {...props} />
}

export function HoverCardContent({ className, side = 'bottom', sideOffset = 4, align = 'center', alignOffset = 4, ...props }: PreviewCardPrimitive.Popup.Props & Pick<PreviewCardPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>) {
  return <PreviewCardPrimitive.Portal data-slot="hover-card-portal">
    <PreviewCardPrimitive.Positioner align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset} className="isolate z-50">
      <PreviewCardPrimitive.Popup data-slot="hover-card-content" className={cn('z-50 w-64 origin-(--transform-origin) rounded-lg border border-hair bg-card p-2.5 text-sm text-ink shadow-menu outline-hidden transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0', className as string)} {...props} />
    </PreviewCardPrimitive.Positioner>
  </PreviewCardPrimitive.Portal>
}

export function HoverCard({ card, children, offset = -28, ...props }: { card: ReactNode; children: ReactElement<Record<string, unknown>>; offset?: number } & Record<string, unknown>) {
  const touch = useMedia(TOUCH)
  if (touch) return cloneElement(children, props)
  return <HoverCardRoot>
    <HoverCardTrigger {...props} delay={450} render={children} />
    <HoverCardContent side="right" align="start" sideOffset={offset} alignOffset={offset < 0 ? 10 : 0} className="flex w-[260px] flex-col gap-1 p-2.5">{card}</HoverCardContent>
  </HoverCardRoot>
}
