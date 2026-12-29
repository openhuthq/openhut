import { useMutation } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { List } from '@openhut/common/api.ts'
import { Invite, Person, type MemberRole } from '@openhut/common/team/team.ts'
import { people } from '@/db/people'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'

const Invites = List(Invite)
const Deleted = z.object({ id: z.string(), deleted: z.boolean() })

const invites = defineStore<Invite>({
  name: 'invites',
  load: async () => (await request({ schema: Invites, path: '/api/invites' })).data,
})

export function useSetRole() {
  return people.useChange({
    to: ({ id, role }: { id: string; role: MemberRole }) => ({ id, patch: { role } }),
    send: ({ id, role }) => request({ schema: Person, path: `/api/members/${id}`, method: 'PATCH', body: { role } }),
  })
}

export function useRemovePerson(onRemoved: () => void) {
  return useMutation({
    mutationFn: ({ id }: { id: string }) => request({ schema: Deleted, path: `/api/members/${id}`, method: 'DELETE' }),
    onSuccess: ({ id }) => people.drop(id).then(onRemoved),
    onError: () => people.again(),
  })
}

export function useResetTwoFactor() {
  return people.useChange({ send: ({ id }: { id: string }) => request({ schema: Person, path: `/api/members/${encodeURIComponent(id)}/two-factor`, method: 'DELETE' }) })
}

export function useInvites({ enabled }: { enabled: boolean }) {
  return invites.use('all', { enabled })
}

export function useCreateInvite() {
  return useMutation({
    mutationFn: (body: { role: MemberRole; email?: string }) => request({ schema: Invite, path: '/api/invites', method: 'POST', body }),
    onSuccess: () => invites.again(),
  })
}

export function useRevokeInvite(onRemoved: () => void) {
  return useMutation({
    mutationFn: ({ id }: { id: string }) => request({ schema: Deleted, path: `/api/invites/${id}`, method: 'DELETE' }),
    onSuccess: ({ id }) => invites.drop(id).then(onRemoved),
    onError: () => invites.again(),
  })
}
