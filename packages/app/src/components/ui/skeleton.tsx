import { cn } from '@/lib/utils'

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn('block shrink-0 rounded-md bg-soft', className)} />
}
