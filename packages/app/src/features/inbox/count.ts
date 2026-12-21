import { useHold } from '@/lib/hold'
import { useInboxAsks } from '@/db/asks'

export function useInboxCount(): number {
  const { away } = useHold()
  return (useInboxAsks().data ?? []).filter((ask) => !away.includes(ask.id)).length
}
