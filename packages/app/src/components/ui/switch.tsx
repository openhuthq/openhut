import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'

export function Switch({ className, size = 'default', onCheckedChange, ...props }: SwitchPrimitive.Root.Props & { size?: 'sm' | 'default' }) {
  return <SwitchPrimitive.Root data-slot="switch" data-size={size} onCheckedChange={(checked, details) => { haptic.selection(); onCheckedChange?.(checked, details) }} className={cn('peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent focus-visible:border-ink p-0 transition-colors duration-150 outline-none after:absolute after:-inset-x-3 after:-inset-y-2 phone:after:inset-y-auto phone:after:top-1/2 phone:after:h-11 phone:after:-translate-y-1/2 aria-invalid:border-destructive data-[size=default]:h-[18.4px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] dark:aria-invalid:border-destructive/50 data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80 data-disabled:cursor-not-allowed data-disabled:opacity-50', className)} {...props}>
    <SwitchPrimitive.Thumb data-slot="switch-thumb" className="pointer-events-none block rounded-full bg-background ring-0 transition-transform duration-150 ease-(--ease-spring) group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:data-checked:translate-x-[calc(100%-2px)] dark:data-checked:bg-primary-foreground group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-unchecked:bg-foreground" />
  </SwitchPrimitive.Root>
}
