import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Memory, type UpdateMemory } from '@openhut/common/bots/memory.ts'
import { request } from '@/lib/api-client'
import { memoryKey } from '@/lib/query-keys'

export function useMemory(botId: string) {
  return useQuery({ queryKey: memoryKey(botId), queryFn: () => request({ schema: Memory, of: botId, path: memoryPath(botId) }) })
}

export function useUpdateMemory(botId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: UpdateMemory) => request({ schema: Memory, of: botId, path: memoryPath(botId), method: 'PATCH', body: patch }),
    onSuccess: (memory) => client.setQueryData(memoryKey(botId), memory),
  })
}

function memoryPath(botId: string) {
  return `/api/bots/${encodeURIComponent(botId)}/memory`
}
