import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PushSettings, type UpdatePushSettings } from '@openhut/common/team/push.ts'
import { request } from '@/lib/api-client'
import { PUSH_KEY } from '@/lib/query-keys'

export function usePushSettings() {
  return useQuery({ queryKey: PUSH_KEY, queryFn: () => request({ schema: PushSettings, path: '/api/push/settings' }) })
}

export function useUpdatePushSettings() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: UpdatePushSettings) => request({ schema: PushSettings, path: '/api/push/settings', method: 'PATCH', body: patch }),
    onSuccess: (settings) => client.setQueryData(PUSH_KEY, settings),
  })
}
