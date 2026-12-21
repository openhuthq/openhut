import { useEffect, type ReactNode } from 'react'
import { isPhone, LAUNCHER, shown } from '@/lib/native'
import { ErrorNote } from '@/components/error-note'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useWaking } from '@/lib/waking'
import { useLast } from '@/lib/motion'

type Me = { data: unknown; error: Error | null; isFetching: boolean; refetch: () => unknown }

export function Gate({ me, children }: { me: Me; children: ReactNode }) {
  const waking = useWaking()
  const open = useLast(me.data || waking?.state === 'waking' ? true : null)
  if (open) return children
  if (me.error) return <Down error={me.error} retrying={me.isFetching} onRetry={() => void me.refetch()} />
  return <Waiting />
}

function Waiting() {
  return <div className="grid h-dvh place-items-center bg-sidebar phone:bg-canvas"><Spinner className="size-5" /></div>
}

function Down({ error, retrying, onRetry }: { error: Error; retrying: boolean; onRetry: () => void }) {
  useEffect(shown, [])
  return <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-sidebar phone:bg-canvas px-8 text-center">
    <ErrorNote message={error.message} />
    <Button variant="secondary" disabled={retrying} onClick={onRetry}>{retrying ? 'Trying…' : 'Try again'}</Button>
    {isPhone() && <Button variant="quiet" onClick={() => location.replace(`${LAUNCHER}/?huts`)}>Your huts</Button>}
  </div>
}
