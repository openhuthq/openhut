import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import { Phone, PhoneSignIn } from '@openhut/common/team/phone.ts'
import { request } from '@/lib/api-client'
import { PHONES_KEY } from '@/lib/query-keys'
import { toastError } from '@/lib/toast'

const PHONE_LIST = List(Phone)
const REMOVED = Deleted('phone')

export function usePhones({ watching }: { watching: boolean }) {
  return useQuery({ queryKey: PHONES_KEY, queryFn: () => request({ schema: PHONE_LIST, path: '/api/sessions' }).then((page) => page.data), refetchInterval: watching ? 3000 : undefined })
}

export function useMakeCode() {
  return useMutation({ mutationFn: () => request({ schema: PhoneSignIn, path: '/api/phone-codes', method: 'POST' }) })
}

export function useSignOutPhone() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string }) => request({ schema: REMOVED, path: `/api/sessions/${encodeURIComponent(id)}`, method: 'DELETE' }),
    onSuccess: ({ id }) => client.setQueryData<Phone[]>(PHONES_KEY, (phones) => phones?.filter((phone) => phone.id !== id)),
    onError: toastError,
  })
}
