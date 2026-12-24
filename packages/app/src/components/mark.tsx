import { markSvg } from '@openhut/common/brand/mark.ts'
import { cn } from '@/lib/utils'

const mark = markSvg('currentColor')

export function Mark({ className }: { className?: string }) {
  return <span data-slot="mark" className={cn('block shrink-0 text-primary dark:text-action [&>svg]:block [&>svg]:size-full', className)} aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} />
}
