import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted } from '@openhut/common/api.ts'
import { Routine, type UpdateRoutine } from '@openhut/common/routines/routine.ts'
import { request } from '@/lib/api-client'
import { routinesKey } from '@/lib/query-keys'

const DELETED_ROUTINE = Deleted('routine')

export function useStopRoutine(agentId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: DELETED_ROUTINE, of: agentId, path: `/api/routines/${encodeURIComponent(id)}`, method: 'DELETE' }),
    onSuccess: (gone) => client.setQueryData<Routine[]>(routinesKey(agentId), (routines) => routines?.filter((each) => each.id !== gone.id)),
  })
}

export function useUpdateRoutine(agentId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & UpdateRoutine) => request({ schema: Routine, of: agentId, path: `/api/routines/${encodeURIComponent(id)}`, method: 'PATCH', body }),
    onSuccess: (routine) => client.setQueryData<Routine[]>(routinesKey(agentId), (routines) => routines?.map((each) => each.id === routine.id ? routine : each)),
  })
}

export function useRunRoutine(agentId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: Routine, of: agentId, path: `/api/routines/${encodeURIComponent(id)}/runs`, method: 'POST' }),
    onSuccess: (routine) => client.setQueryData<Routine[]>(routinesKey(agentId), (routines) => routines?.map((each) => each.id === routine.id ? routine : each)),
  })
}
