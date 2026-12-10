import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Admin, WaitingAccount } from '@openhut/common/admin/admin.ts'
import { List } from '@openhut/common/api.ts'
import { request } from '@/lib/api-client'
import { ADMIN_KEY, WAITLIST_KEY } from '@/lib/query-keys'
import { toast, toastError } from '@/lib/toast'

const TestEmail = z.object({ object: z.literal('test_email'), to: z.string() })

export function useTestEmail() {
  return useMutation({
    mutationFn: () => request({ schema: TestEmail, path: '/api/settings/test-emails', method: 'POST' }),
    onSuccess: ({ to }) => toast('Test email sent', `Check ${to}.`),
    onError: toastError,
  })
}

export function useWaitlistOpen(enabled: boolean): boolean {
  return !!useQuery({ queryKey: ADMIN_KEY, queryFn: () => request({ schema: Admin, computer: 'local', path: '/api/admin' }), enabled }).data?.waitlist
}

export function useWaitlist() {
  return useQuery({ queryKey: WAITLIST_KEY, queryFn: () => request({ schema: List(WaitingAccount), path: '/api/admin/waitlist' }) })
}

export function useApprove() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: WaitingAccount, path: `/api/admin/waitlist/${encodeURIComponent(id)}/approval`, method: 'POST' }),
    onSuccess: (approved) => {
      client.setQueryData<List<WaitingAccount>>(WAITLIST_KEY, (list) => list && { ...list, data: list.data.filter((each) => each.id !== approved.id) })
      if (approved.emailed) toast('Approved', `${approved.email} got the “You’re in!” email.`)
      else toast('Approved, but the email didn’t send', `Let ${approved.email} know yourself.`)
    },
    onError: toastError,
  })
}
