import { useIsFetching, useQuery } from '@tanstack/react-query'
import { botKey } from '@/lib/query-keys'

// The inbox service requires edit access even to list routines and webhooks.
// A disabled or failed query may still contain a previous editor's data.
export function useEditorList<T>({ botId, canEdit, name, queryKey, queryFn }: {
  botId: string
  canEdit: boolean
  name: 'routines' | 'webhooks'
  queryKey: string[]
  queryFn: () => Promise<T[]>
}) {
  const checking = useIsFetching({ queryKey: botKey(botId), exact: true }) > 0
  const enabled = canEdit && !checking
  // Opening a detail over an active Setup list must not clear its rows and scroll.
  const query = useQuery({ queryKey, queryFn, enabled, refetchOnMount: (current) => !current.isActive() })
  return {
    data: enabled && query.isSuccess && query.fetchStatus === 'idle' ? query.data : undefined,
    error: checking ? null : canEdit ? query.error : new Error(`Only the bot owner or an admin can view ${name}.`),
  }
}
