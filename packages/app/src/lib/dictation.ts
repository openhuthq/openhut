import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Voice, type VoiceProviderId } from '@openhut/common/models/provider.ts'
import { request } from '@/lib/api-client'
import { VOICE_KEY } from '@/lib/query-keys'

export function useVoice() {
  return useQuery({ queryKey: VOICE_KEY, queryFn: () => request({ schema: Voice, path: '/api/voice' }) })
}

export function useSetVoice() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (provider: VoiceProviderId | null) => request({ schema: Voice, path: '/api/voice', method: 'PATCH', body: { provider } }),
    onSuccess: (voice) => client.setQueryData(VOICE_KEY, voice),
  })
}

export function useDictation() {
  return { on: !!useVoice().data?.provider }
}
