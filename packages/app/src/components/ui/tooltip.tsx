import type { ReactElement } from 'react'
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

export function TooltipRoot(props: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

export function TooltipTrigger(props: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

export function TooltipContent({ className, side = 'top', sideOffset = 6, align = 'center', alignOffset = 0, children, ...props }: TooltipPrimitive.Popup.Props & Pick<TooltipPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>) {
  return <TooltipPrimitive.Portal>
    <TooltipPrimitive.Positioner align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset} className="isolate z-50">
      <TooltipPrimitive.Popup data-slot="tooltip-content" className={cn('z-50 inline-flex w-fit max-w-xs origin-(--transform-origin) items-center gap-1.5 rounded-md bg-ink px-2 py-1 text-xs text-card shadow-menu pops', className)} {...props}>{children}</TooltipPrimitive.Popup>
    </TooltipPrimitive.Positioner>
  </TooltipPrimitive.Portal>
}

export function Tooltip({ label, side = 'bottom', hover = true, children }: { label: string; hover?: boolean; side?: 'bottom' | 'right'; children: ReactElement<Record<string, unknown>> }) {
  const touch = useMedia(TOUCH)
  if (touch) return children
  return <TooltipRoot onOpenChange={(open, details) => {
    if (open && !hover && details.reason === 'trigger-hover') details.cancel()
  }}>
    <TooltipTrigger delay={300} render={children} />
    <TooltipContent side={side}>{label}</TooltipContent>
  </TooltipRoot>
}
