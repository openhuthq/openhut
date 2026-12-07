import { useQuery } from '@tanstack/react-query'
import { List } from '@openhut/common/api.ts'
import { Thread } from '@openhut/common/threads/thread.ts'
import { request } from '@/lib/api-client'
import { WORK_KEY } from '@/lib/query-keys'
import { withProgress } from '@/features/work/model'

const THREAD_LIST = List(Thread)

export function useWork() {
  return useQuery({
    queryKey: WORK_KEY,
    queryFn: async () => withProgress((await request({ schema: THREAD_LIST, path: '/api/threads?progress=1' })).data),
  })
}
