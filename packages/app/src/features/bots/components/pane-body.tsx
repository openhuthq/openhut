import type { ReactNode } from 'react'
import { useMoreBelow } from '@/lib/more-below'
import { cn } from '@/lib/utils'

export function PaneBody({ children }: { children: ReactNode }) {
  const { ref, more } = useMoreBelow<HTMLDivElement>()
  return <div ref={ref} className={cn('no-scrollbar -ml-2.5 flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto pr-[22px] pb-2 phone:ml-0 phone:gap-6 phone:pr-0 phone:pb-6', more && 'fade-b')}>{children}</div>
}
