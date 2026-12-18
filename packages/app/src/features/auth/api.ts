import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Invite, Person, Session } from '@openhut/common/team/team.ts'
import * as z from 'zod/mini'
import { inviteKey } from '@/lib/query-keys'
import { request } from '@/lib/api-client'
import { openhut } from '@/lib/openhut'
import { authCall } from '@/lib/auth-call'
import { hold } from '@/lib/hold'
import { navigate } from '@/lib/router'
import { hereUrl, isPhone, leaveHut } from '@/lib/native'

const Reset = z.object({ object: z.literal('password_reset') })

export function useInviteLink(token: string) {
  return useQuery({ queryKey: inviteKey(token), queryFn: () => request({ schema: Invite, path: `/api/invites/${encodeURIComponent(token)}` }), retry: false })
}

function useSignedIn<T>(mutationFn: (body: T) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({ mutationFn, onSuccess: () => { client.clear(); navigate('/', true) } })
}

export const useCreatePerson = () => useSignedIn((body: { email: string; password: string }) => request({ schema: Person, path: '/api/members', method: 'POST', body }))

export function useJoin() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (body: { inviteToken: string; name: string; email: string; password?: string }) => {
      await request({ schema: Person, path: '/api/members', method: 'POST', body })
      return openhut.account.me().then(() => true, () => false)
    },
    onSuccess: (signedIn) => { client.clear(); navigate(signedIn ? '/' : '/login?joined=1', true) },
  })
}

export function useCreateSession() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { email: string; password: string }) => authCall<{ twoFactorRedirect?: boolean }>('/sign-in/email', body)
      .catch((err: Error) => { throw new Error(/invalid email or password/i.test(err.message) ? 'That email and password don’t match. Try again.' : err.message) }),
    onSuccess: ({ twoFactorRedirect }) => { client.clear(); navigate(twoFactorRedirect ? '/two-factor' : '/', true) },
  })
}

export const useFinishReset = () => useSignedIn((body: { token: string; password: string }) => request({ schema: Session, path: '/api/password-resets', method: 'PATCH', body }))

export function useStartReset() {
  return useMutation({ mutationFn: (body: { email: string }) => request({ schema: Reset, path: '/api/password-resets', method: 'POST', body }) })
}

export function useSignOut() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      await hold.flush()
      return request({ schema: z.object({ deleted: z.boolean() }), path: '/api/sessions/current', method: 'DELETE' })
    },
    onSuccess: () => {
      if (isPhone()) return leaveHut(hereUrl()).then(() => new Promise<void>(() => {}))
      client.clear()
      navigate('/login', true)
    },
  })
}
