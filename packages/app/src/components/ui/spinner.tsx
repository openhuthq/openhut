import { Loading03Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { cn } from '@/lib/utils'

export function Spinner({ className }: { className?: string }) {
  return <HugeiconsIcon icon={Loading03Icon} data-slot="spinner" role="status" aria-label="Loading" className={cn('size-4 shrink-0 animate-spin', className)} />
}
