import type { ComponentProps } from 'react'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { cn } from '@/lib/utils'

export function Slider({ className, label, ...props }: ComponentProps<typeof SliderPrimitive.Root> & { label: string }) {
  return <SliderPrimitive.Root className={cn('w-full', className)} {...props}>
    <SliderPrimitive.Control className="flex h-5 w-full touch-none items-center select-none">
      <SliderPrimitive.Track className="relative h-1.5 w-full rounded-full bg-hover">
        <SliderPrimitive.Indicator className="rounded-full bg-primary" />
        <SliderPrimitive.Thumb aria-label={label} className="size-4 rounded-full border-2 border-primary bg-card shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" />
      </SliderPrimitive.Track>
    </SliderPrimitive.Control>
  </SliderPrimitive.Root>
}
