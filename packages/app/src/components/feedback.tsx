import type { ReactNode } from 'react'
import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

type Props = { message: ReactNode; className?: string; error?: unknown; id?: string }

export function Feedback(props: Props) {
  const { message, className, id } = props
  const failure = 'error' in props
  if (!message || (failure && !props.error)) return null
  return <span id={id} role={failure ? 'alert' : 'status'} className={cn('flex min-w-0 items-start gap-1.5 text-sm font-normal whitespace-normal', failure ? 'text-ink' : 'text-mute', className)}>
    {failure && <span className="grid h-lh shrink-0 place-items-center text-fail"><I icon={CancelCircleIcon} size={14} /></span>}
    <span className="min-w-0 [overflow-wrap:anywhere]">{message}</span>
  </span>
}
