import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Props = { message: ReactNode; className?: string; error?: unknown; id?: string }

export function Feedback(props: Props) {
  const { message, className, id } = props
  const failure = 'error' in props
  if (!message || (failure && !props.error)) return null
  return <span id={id} role={failure ? 'alert' : 'status'} className={cn('block min-w-0 text-sm font-normal whitespace-normal [overflow-wrap:anywhere]', failure ? 'text-fail' : 'text-mute', className)}>{message}</span>
}
