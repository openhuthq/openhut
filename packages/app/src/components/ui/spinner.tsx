import { Loading03Icon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

export function Spinner({ className }: { className?: string }) {
  return <Icon icon={Loading03Icon} aria-hidden={undefined} data-slot="spinner" role="status" aria-label="Loading" className={cn('size-4 shrink-0 motion-safe:animate-spin', className)} />
}
