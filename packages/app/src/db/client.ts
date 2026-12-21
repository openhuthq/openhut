import { QueryClient } from '@tanstack/react-query'
import { BOTS_KEY, DELEGATIONS_KEY, ME_KEY, SETUP_KEY, THREADS_KEY, VOICE_KEY } from '../lib/query-keys.ts'

export const client = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failures, error) => failures < 2 && !('status' in error && typeof error.status === 'number' && error.status < 500),
    },
  },
})

// Virtual rows mount as the reader scrolls. Reuse shared data across those mounts
// and quick chat switches. Live events and mutations can still invalidate it immediately.
for (const key of [ME_KEY, SETUP_KEY, VOICE_KEY, BOTS_KEY, THREADS_KEY, DELEGATIONS_KEY, ['people'], ['asks']]) {
  client.setQueryDefaults(key, { staleTime: 15_000 })
}
