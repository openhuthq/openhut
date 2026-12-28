import { useIsFetching } from '@tanstack/react-query'
import type { defineStore } from '@/db/store'
import { botKey } from '@/lib/query-keys'

export function useEditorList<Row extends { id: string }>({ store, botId, canEdit, name }: { store: ReturnType<typeof defineStore<Row>>; botId: string; canEdit: boolean; name: string }) {
  const checking = useIsFetching({ queryKey: botKey(botId), exact: true }) > 0
  const found = store.use(botId, { enabled: canEdit, refetchOnMount: (query) => !query.isActive() })
  if (canEdit) return { data: found.data, error: found.error, isFetching: found.isFetching, refetch: found.refetch }
  return { data: undefined, error: checking ? null : new Error(`Only the bot owner or an admin can view ${name}.`), isFetching: checking }
}
