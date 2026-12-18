import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Admin } from '@openhut/common/admin/admin.ts'
import { request } from '@/lib/api-client'
import { ADMIN_KEY } from '@/lib/query-keys'

const TestEmail = z.object({ object: z.literal('test_email'), to: z.string() })

export function useTestEmail() {
  return useMutation({
    mutationFn: () => request({ schema: TestEmail, path: '/api/settings/test-emails', method: 'POST' }),
  })
}

// Older runtimes don't include canUpdate on /me.
export function useUpdatesHere(enabled: boolean) {
  return useQuery({ queryKey: ADMIN_KEY, queryFn: () => request({ schema: Admin, computer: 'local', path: '/api/admin' }), enabled })
}
