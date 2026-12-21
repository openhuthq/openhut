import { useMutation } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { List } from '@openhut/common/api.ts'
import { Provider } from '@openhut/common/models/provider.ts'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'

const PROVIDER_LIST = List(Provider)

export const providers = defineStore<Provider>({
  name: 'providers',
  load: async () => (await request({ schema: PROVIDER_LIST, path: '/api/providers' })).data,
})

export function useProviders({ enabled = true } = {}) {
  return providers.use('all', { enabled })
}

export function useSetDefaultModel() {
  return useMutation({
    mutationFn: (model: string | null) => request({ schema: z.object({ model: z.nullable(z.string()) }), path: '/api/providers/default-model', method: 'PUT', body: { model } }),
    onSuccess: () => providers.again(),
  })
}
