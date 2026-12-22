import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { cn } from '@/lib/utils'

export function ErrorNote({ message, className }: { message?: string; className?: string }) {
  if (!message) return null
  return <Alert variant="destructive" data-error className={className}><Icon icon={CancelCircleIcon} size={16} /><AlertDescription>{message}</AlertDescription></Alert>
}

export function Failed({ line, busy, onRetry, className }: { line: string; busy?: boolean; onRetry?: () => void; className?: string }) {
  return <div role="alert" data-error className={cn('mx-auto flex max-w-[320px] flex-col items-center gap-3 p-6 text-center', className)}>
    <p className="m-0 text-base/[21px] text-body wrap-anywhere">{line}</p>
    {onRetry && <Button variant="secondary" disabled={busy} onClick={onRetry}>{busy ? 'Trying…' : 'Try again'}</Button>}
  </div>
}

type Loading = { error: Error | null; isFetching: boolean; refetch?: () => unknown }

/** Something didn't load. The button does what the message would only have asked for. */
export function LoadError({ of, line, className }: { of: Loading | Loading[]; line?: string; className?: string }) {
  const failed = [of].flat().filter((query) => query.error)
  if (!failed.length) return null
  return <Failed className={className} line={line ?? failed[0].error!.message.replace(/ Try again( in a moment)?\.$/, '')}
    busy={failed.some((query) => query.isFetching)} onRetry={failed.some((query) => query.refetch) ? () => { for (const query of failed) void query.refetch?.() } : undefined} />
}
