import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { List } from '@openhut/common/api.ts'
import { Provider } from '@openhut/common/models/provider.ts'
import { request } from '@/lib/api-client'
import { PROVIDERS_KEY } from '@/lib/query-keys'

const PROVIDER_LIST = List(Provider)

export function useProviders({ enabled = true } = {}) {
  return useQuery({ queryKey: PROVIDERS_KEY, enabled, queryFn: () => request({ schema: PROVIDER_LIST, path: '/api/providers' }).then((page) => page.data) })
}


export function useSetDefaultModel() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (model: string | null) => request({ schema: z.object({ model: z.nullable(z.string()) }), path: '/api/providers/default-model', method: 'PUT', body: { model } }),
    onSuccess: () => client.invalidateQueries({ queryKey: PROVIDERS_KEY }),
  })
}
