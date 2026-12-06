import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { PreviewCard } from '@base-ui/react/preview-card'
import { TOUCH, useMedia } from '@/lib/media'

export function HoverCard({ card, children, offset = -28, ...props }: { card: ReactNode; children: ReactElement<Record<string, unknown>>; offset?: number } & Record<string, unknown>) {
  const touch = useMedia(TOUCH)
  if (touch) return cloneElement(children, props)
  return <PreviewCard.Root>
    <PreviewCard.Trigger {...props} delay={450} render={children} />
    <PreviewCard.Portal>
      <PreviewCard.Positioner className="z-50" side="right" align="start" sideOffset={offset} alignOffset={offset < 0 ? 10 : 0}>
        <PreviewCard.Popup className="flex w-[260px] flex-col gap-1 rounded-xl border-[0.5px] border-hair bg-card p-2.5 shadow-peek transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0">{card}</PreviewCard.Popup>
      </PreviewCard.Positioner>
    </PreviewCard.Portal>
  </PreviewCard.Root>
}
