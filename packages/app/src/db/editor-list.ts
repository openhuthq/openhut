import { useIsFetching } from '@tanstack/react-query'
import type { defineStore } from '@/db/store'
import { botKey } from '@/lib/query-keys'

export function useEditorList<Row extends { id: string }>({ store, botId, canEdit, name }: { store: ReturnType<typeof defineStore<Row>>; botId: string; canEdit: boolean; name: string }) {
  const checking = useIsFetching({ queryKey: botKey(botId), exact: true }) > 0
  const enabled = canEdit && !checking
  const found = store.use(botId, { enabled, refetchOnMount: (query) => !query.isActive() })
  return {
    data: enabled && found.isSuccess && found.fetchStatus === 'idle' ? found.data : undefined,
    error: checking ? null : canEdit ? found.error : new Error(`Only the bot owner or an admin can view ${name}.`),
    isFetching: found.isFetching,
    refetch: canEdit ? found.refetch : undefined,
  }
}
