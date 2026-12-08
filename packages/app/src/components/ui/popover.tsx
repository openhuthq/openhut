import type { ComponentProps } from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { PHONE_SHEET } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export function Popover(props: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

export function PopoverTrigger(props: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

export function PopoverContent({ className, align = 'end', alignOffset = 0, side = 'bottom', sideOffset = 6, ...props }: PopoverPrimitive.Popup.Props & Pick<PopoverPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>) {
  return <PopoverPrimitive.Portal>
    <PopoverPrimitive.Backdrop className={PHONE_SHEET.backdrop} />
    <PopoverPrimitive.Positioner align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset} className={cn('isolate z-50', PHONE_SHEET.positioner)}>
      <PopoverPrimitive.Popup data-slot="popover-content" className={cn('z-50 flex w-max max-w-[min(320px,calc(100vw-24px))] min-w-[240px] origin-(--transform-origin) flex-col gap-3 rounded-lg border border-hair bg-card p-3 text-sm text-ink shadow-menu outline-hidden', className as string, PHONE_SHEET.popup)} {...props} />
    </PopoverPrimitive.Positioner>
  </PopoverPrimitive.Portal>
}

export function PopoverHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="popover-header" className={cn('flex flex-col gap-0.5 text-sm', className)} {...props} />
}

export function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return <PopoverPrimitive.Title data-slot="popover-title" className={cn('font-medium', className as string)} {...props} />
}

export function PopoverDescription({ className, ...props }: PopoverPrimitive.Description.Props) {
  return <PopoverPrimitive.Description data-slot="popover-description" className={cn('text-mute', className as string)} {...props} />
}
