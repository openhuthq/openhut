import { useEditorList } from '@/lib/queries/editor-list'
import { List } from '@openhut/common/api.ts'
import { Routine } from '@openhut/common/routines/routine.ts'
import { request } from '@/lib/api-client'
import { routinesKey } from '@/lib/query-keys'

const ROUTINE_LIST = List(Routine)

export function useRoutines(botId: string, canEdit: boolean) {
  return useEditorList({
    botId: botId, canEdit, name: 'routines',
    queryKey: routinesKey(botId),
    queryFn: () => request({ schema: ROUTINE_LIST, of: botId, path: `/api/routines?${new URLSearchParams({ agentId: botId })}` }).then((page) => page.data),
  })
}
