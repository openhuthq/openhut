import { useHold } from '@/lib/hold'
import { useInboxAsks } from '@/lib/queries/asks'

export function useInboxCount(): number {
  const { away } = useHold()
  return (useInboxAsks().data ?? []).filter((ask) => !away.includes(ask.id)).length
}
