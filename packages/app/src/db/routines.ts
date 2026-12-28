import { Deleted, List } from '@openhut/common/api.ts'
import { Routine, type UpdateRoutine } from '@openhut/common/routines/routine.ts'
import { useEditorList } from '@/db/editor-list'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { notice } from '@/lib/toast'

const ROUTINE_LIST = List(Routine)
const DELETED_ROUTINE = Deleted('routine')

const pathOf = (id: string) => `/api/routines/${encodeURIComponent(id)}`

export const routines = defineStore<Routine>({
  name: 'routines',
  part: (routine) => routine.agentId,
  load: async (botId) => (await request({ schema: ROUTINE_LIST, of: botId, path: `/api/routines?${new URLSearchParams({ agentId: botId })}` })).data,
})

export function useRoutines(botId: string, canEdit: boolean) {
  return useEditorList({ store: routines, botId, canEdit, name: 'routines' })
}

export function useStopRoutine(botId: string) {
  return routines.useChange({
    to: (id: string) => ({ id, patch: null }),
    send: (id) => request({ schema: DELETED_ROUTINE, of: botId, path: pathOf(id), method: 'DELETE' }).then(() => null),
    onError: () => notice({ title: 'Couldn’t remove the routine', note: 'It’s back on the list. Try again.', failure: true }),
  })
}

export function useUpdateRoutine(botId: string) {
  return routines.useChange({
    to: ({ id, ...patch }: { id: string } & UpdateRoutine) => ({ id, patch }),
    send: ({ id, ...body }) => request({ schema: Routine, of: botId, path: pathOf(id), method: 'PATCH', body }),
  })
}

export function useRunRoutine(botId: string) {
  return routines.useChange({ send: (id: string) => request({ schema: Routine, of: botId, path: `${pathOf(id)}/runs`, method: 'POST' }) })
}
