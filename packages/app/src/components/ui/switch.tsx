import type { ComponentProps } from 'react'
import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { cn } from '@/lib/utils'

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return <SwitchPrimitive.Root className={cn('relative inline-block h-[18px] w-8 shrink-0 cursor-pointer rounded-full border-0 bg-mid p-0 align-middle data-checked:bg-pass data-disabled:cursor-not-allowed data-disabled:opacity-50 phone:h-[31px] phone:w-[51px]', className)} {...props}>
    <SwitchPrimitive.Thumb className="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-white shadow-[0_3px_8px_oklch(0%_0_0/.15),0_1px_1px_oklch(0%_0_0/.16)] [transition:translate_.2s] data-checked:translate-x-3.5 phone:size-[27px] phone:data-checked:translate-x-5" />
  </SwitchPrimitive.Root>
}
