import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Deleted } from '@openhut/common/api.ts'
import { Routine, type UpdateRoutine } from '@openhut/common/routines/routine.ts'
import { request } from '@/lib/api-client'
import { routinesKey } from '@/lib/query-keys'

const DELETED_ROUTINE = Deleted('routine')

export function useStopRoutine(botId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: DELETED_ROUTINE, of: botId, path: `/api/routines/${encodeURIComponent(id)}`, method: 'DELETE' }),
    onSuccess: (gone) => client.setQueryData<Routine[]>(routinesKey(botId), (routines) => routines?.filter((each) => each.id !== gone.id)),
  })
}

export function useUpdateRoutine(botId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & UpdateRoutine) => request({ schema: Routine, of: botId, path: `/api/routines/${encodeURIComponent(id)}`, method: 'PATCH', body }),
    onMutate: async ({ id, ...body }) => {
      await client.cancelQueries({ queryKey: routinesKey(botId) })
      const before = client.getQueryData<Routine[]>(routinesKey(botId))
      client.setQueryData<Routine[]>(routinesKey(botId), (routines) => routines?.map((each) => each.id === id ? { ...each, ...body } : each))
      return { before }
    },
    onError: (_error, _input, saved) => client.setQueryData(routinesKey(botId), saved?.before),
    onSuccess: (routine) => client.setQueryData<Routine[]>(routinesKey(botId), (routines) => routines?.map((each) => each.id === routine.id ? routine : each)),
  })
}

export function useRunRoutine(botId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: Routine, of: botId, path: `/api/routines/${encodeURIComponent(id)}/runs`, method: 'POST' }),
    onSuccess: (routine) => client.setQueryData<Routine[]>(routinesKey(botId), (routines) => routines?.map((each) => each.id === routine.id ? routine : each)),
  })
}
