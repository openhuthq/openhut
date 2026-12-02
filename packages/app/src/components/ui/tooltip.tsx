import type { ReactElement } from 'react'
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'
import { TOUCH, useMedia } from '@/lib/media'

export function Tooltip({ label, side = 'bottom', children }: { label: string; side?: 'bottom' | 'right'; children: ReactElement<Record<string, unknown>> }) {
  const touch = useMedia(TOUCH)
  if (touch) return children
  return <TooltipPrimitive.Root>
    <TooltipPrimitive.Trigger delay={300} render={children} />
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner className="z-50" side={side} sideOffset={6}>
        <TooltipPrimitive.Popup className="rounded-md bg-ink px-2 py-1 text-[12px] text-card shadow-menu">{label}</TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
}
