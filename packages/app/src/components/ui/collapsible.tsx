import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible'
import { cn } from '@/lib/utils'

const OPENING_MS = 250

export function Collapsible({ className, onOpenChange, ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" className={cn('scroll-mt-14 scroll-mb-12', className as string)} {...props}
    onOpenChange={(open, details) => { onOpenChange?.(open, details); if (open) reveal(details.event.target) }} />
}

// Scrolls along as the panel grows, so what opens at the bottom of a page is never out of sight.
function reveal(trigger: EventTarget | null) {
  const opened = trigger instanceof Element && trigger.closest('[data-slot=collapsible]')
  if (opened && opened.closest('[data-thread-view]')) return
  const until = performance.now() + OPENING_MS
  const follow = () => {
    if (opened) opened.scrollIntoView({ block: 'nearest' })
    if (performance.now() < until) requestAnimationFrame(follow)
  }
  requestAnimationFrame(follow)
}

export function CollapsibleTrigger(props: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />
}

export function CollapsibleContent({ className, ...props }: CollapsiblePrimitive.Panel.Props) {
  return <CollapsiblePrimitive.Panel data-slot="collapsible-content" className={cn('h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-200 ease-out data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0 motion-reduce:transition-none', className as string)} {...props} />
}
