import { useQuery } from '@tanstack/react-query'
import { Usage } from '@openhut/common/usage.ts'
import { request } from '@/lib/api-client'
import { USAGE_KEY } from '@/lib/query-keys'

export function useUsage() {
  return useQuery({ queryKey: USAGE_KEY, queryFn: () => request({ schema: Usage, path: '/api/usage' }) })
}
