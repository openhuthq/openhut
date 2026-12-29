import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Admin, AntigravitySignIn, CodexSignIn, SeatSignIn, SeatUsage } from '@openhut/common/admin/admin.ts'
import { Provider, type CreateAttempt, type ProviderId } from '@openhut/common/models/provider.ts'
import { request } from '@/lib/api-client'
import { openhut } from '@/lib/openhut'
import { bots } from '@/db/bots'
import { providers } from '@/db/models'
import { ADMIN_KEY, codexSignInKey, SEAT_USAGE_KEY } from '@/lib/query-keys'

const pathOf = (id: ProviderId) => `/api/providers/${id}`

export function useConnectProvider() {
  return providers.useChange({ send: ({ id, apiKey, baseUrl }: { id: ProviderId; apiKey: string; baseUrl?: string }) => request({ schema: Provider, path: pathOf(id), method: 'PATCH', body: { apiKey, baseUrl } }), after: () => void providers.again() })
}

export function useReportAttempt() {
  return useMutation({
    mutationFn: ({ id, ...body }: { id: ProviderId } & CreateAttempt) => openhut.fetch({ path: `${pathOf(id)}/attempts`, init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } }),
  })
}

export function useRefreshProvider() {
  return useMutation({
    mutationFn: (id: ProviderId) => request({ schema: Provider, path: `${pathOf(id)}/refreshes`, method: 'POST' }),
    onSuccess: () => providers.again(),
  })
}

export function useDisconnectProvider(onDisconnected: (id: ProviderId) => void) {
  return useMutation({
    mutationFn: (id: ProviderId) => request({ schema: Provider, path: pathOf(id), method: 'DELETE' }),
    onSuccess: (_saved, id) => {
      onDisconnected(id)
      return Promise.all([providers.again(), bots.again()])
    },
  })
}

export function useSetModel() {
  return providers.useChange({
    to: ({ id, model, on }: { id: ProviderId; model: string; on: boolean }) => ({ id, patch: (provider) => ({ models: provider.models.map((each) => each.id === model ? { ...each, on } : each) }) }),
    send: ({ id, model, on }) => request({ schema: Provider, path: pathOf(id), method: 'PATCH', body: { models: [{ id: model, on }] } }),
    after: () => void providers.again(),
  })
}

export function useCodexSignIn({ onSignedIn, resume, onStarted }: { onSignedIn: () => void; resume?: string; onStarted?: (id: string) => void }) {
  const started = useRef(!!resume)
  const finished = useRef(false)
  const start = useMutation({ mutationFn: () => request({ schema: CodexSignIn, path: '/api/admin/codex-sign-ins', method: 'POST' }), onSuccess: ({ id }) => onStarted?.(id) })
  const id = start.isIdle ? resume : start.data?.id
  const poll = useQuery({
    queryKey: codexSignInKey(id),
    enabled: !!id,
    queryFn: () => request({ schema: CodexSignIn, path: `/api/admin/codex-sign-ins/${encodeURIComponent(id ?? '')}` }),
    refetchInterval: (query) => query.state.data?.status === 'complete' ? false : 2500,
    retry: false,
    gcTime: 0,
  })
  const { mutate } = start
  useEffect(() => {
    if (started.current) return
    started.current = true
    mutate()
  }, [mutate])
  const done = poll.data?.status === 'complete'
  useEffect(() => {
    if (!done || finished.current) return
    finished.current = true
    void Promise.resolve(providers.again()).finally(onSignedIn)
  }, [done, onSignedIn])
  return { signIn: start.data ?? poll.data, error: start.error ?? poll.error, restart: () => start.mutate() }
}

export function useAdmin() {
  return useQuery({ queryKey: ADMIN_KEY, queryFn: () => request({ schema: Admin, computer: 'local', path: '/api/admin' }) })
}

export function useSeatUsage(enabled: boolean) {
  return useQuery({ queryKey: SEAT_USAGE_KEY, queryFn: () => request({ schema: SeatUsage, computer: 'local', path: '/api/admin/seat-usage' }), retry: false, enabled })
}

export function useStartSeatSignIn() {
  return useMutation({ mutationFn: () => request({ schema: SeatSignIn, computer: 'local', path: '/api/admin/seat-sign-ins', method: 'POST' }) })
}

export function useCompleteSeatSignIn() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, code }: { id: string; code: string }) => request({ schema: SeatSignIn, computer: 'local', path: `/api/admin/seat-sign-ins/${encodeURIComponent(id)}`, method: 'PATCH', body: { code } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ADMIN_KEY })
      void bots.again()
      return providers.again()
    },
  })
}

export function useStartAntigravitySignIn() {
  return useMutation({ mutationFn: () => request({ schema: AntigravitySignIn, computer: 'local', path: '/api/admin/antigravity-sign-ins', method: 'POST' }) })
}

export function useCompleteAntigravitySignIn() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, code }: { id: string; code: string }) => request({ schema: AntigravitySignIn, computer: 'local', path: `/api/admin/antigravity-sign-ins/${encodeURIComponent(id)}`, method: 'PATCH', body: { code } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ADMIN_KEY })
      void bots.again()
      return providers.again()
    },
  })
}
