import type { ComponentProps } from 'react'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { cn } from '@/lib/utils'

export function Slider({ className, label, ...props }: ComponentProps<typeof SliderPrimitive.Root> & { label: string }) {
  return <SliderPrimitive.Root render={<span />} className={cn('block w-full', className)} {...props}>
    <SliderPrimitive.Control render={<span />} className="flex h-5 w-full touch-none items-center select-none">
      <SliderPrimitive.Track render={<span />} className="relative block h-1.5 w-full rounded-full bg-hover">
        <SliderPrimitive.Indicator render={<span />} className="block rounded-full bg-primary" />
        <SliderPrimitive.Thumb render={<span />} aria-label={label} className="block size-4 rounded-full border-2 border-primary bg-card shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" />
      </SliderPrimitive.Track>
    </SliderPrimitive.Control>
  </SliderPrimitive.Root>
}
