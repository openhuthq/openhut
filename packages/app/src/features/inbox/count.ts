import { useSyncExternalStore } from 'react'
import { hold } from '@/features/inbox/hold'
import { useInboxAsks } from '@/lib/queries/asks'

export function useHold() {
  return useSyncExternalStore(hold.subscribe, hold.read)
}

export function useInboxCount(): number {
  const { away } = useHold()
  return (useInboxAsks().data ?? []).filter((ask) => !away.includes(ask.id)).length
}
