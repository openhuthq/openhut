import { useQuery } from '@tanstack/react-query'
import { Setup } from '@openhut/common/team/team.ts'
import { SETUP_KEY } from '@/lib/query-keys'
import { request } from '@/lib/api-client'

export function useSetup() {
  return useQuery({ queryKey: SETUP_KEY, queryFn: () => request({ schema: Setup, path: '/api/install' }) })
}

export function usePushReady(): boolean {
  return !!useSetup().data?.push
}

export function useCloudUrl(): string | null {
  return useSetup().data?.cloudUrl ?? null
}
