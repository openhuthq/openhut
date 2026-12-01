import type { ComponentProps } from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { PHONE_SHEET } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger

export function PopoverContent({ className, align = 'end', side = 'bottom', sideOffset = 6, initialFocus, ...props }: ComponentProps<typeof PopoverPrimitive.Popup> & Pick<ComponentProps<typeof PopoverPrimitive.Positioner>, 'align' | 'side' | 'sideOffset'>) {
  return <PopoverPrimitive.Portal>
    <PopoverPrimitive.Backdrop className={PHONE_SHEET.backdrop} />
    <PopoverPrimitive.Positioner className={cn('z-50', PHONE_SHEET.positioner)} align={align} side={side} sideOffset={sideOffset}>
      <PopoverPrimitive.Popup initialFocus={initialFocus} className={cn('-mt-[.5px] flex w-max max-w-[min(320px,calc(100vw-24px))] min-w-[240px] flex-col gap-3 rounded-lg border border-hair bg-card p-3 shadow-menu outline-none', className, PHONE_SHEET.popup)} {...props} />
    </PopoverPrimitive.Positioner>
  </PopoverPrimitive.Portal>
}
