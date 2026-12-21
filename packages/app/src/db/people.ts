import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { List } from '@openhut/common/api.ts'
import { Me, Person } from '@openhut/common/team/team.ts'
import { defineStore } from '@/db/store'
import { request, RequestError } from '@/lib/api-client'
import { openhut } from '@/lib/openhut'
import { ME_KEY } from '@/lib/query-keys'

const People = List(Person)

export const people = defineStore<Person>({
  name: 'people',
  load: async () => (await request({ schema: People, path: '/api/members' })).data,
})

export function usePeople() {
  return people.use()
}

export function useMe({ fresh = false }: { fresh?: boolean } = {}) {
  return useQuery({ queryKey: ME_KEY, queryFn: () => openhut.account.me(), ...(fresh && { refetchOnMount: 'always' as const, refetchOnWindowFocus: 'always' as const }), retry: (count, error) => count < 3 && !(error instanceof RequestError && error.status === 401) })
}

export function useUpdateMe() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => request({ schema: Me, path: '/api/me', method: 'PATCH', body: { name } }),
    onSuccess: (me) => {
      client.setQueryData(ME_KEY, me)
      void people.again()
    },
  })
}

export function useOwner(): string {
  return useMe().data?.user.email ?? ''
}

export function useIsOwner(): boolean {
  return useMe().data?.user.role === 'owner'
}

export function useIsAdmin(): boolean {
  const role = useMe().data?.user.role
  return role === 'owner' || role === 'admin'
}
