import * as z from 'zod/mini'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Billing, CloudError, CloudMe, OrgStatus, SlugCheck, cloudCall } from '@/lib/cloud'
import { openhut } from '@/lib/openhut'
import { CLOUD_BILLING_KEY, CLOUD_KEY, cloudSlugKey, cloudStatusKey } from '@/lib/query-keys'

const Made = z.object({ slug: z.string() })

export function useMe() {
  return useQuery({
    queryKey: CLOUD_KEY,
    queryFn: () => cloudCall({ url: '/api/me', schema: CloudMe }).catch((error: unknown) => {
      if (error instanceof CloudError && error.status === 401) return null
      throw error
    }),
    retry: false,
  })
}

export function useSlug(slug: string) {
  return useQuery({
    queryKey: cloudSlugKey(slug),
    queryFn: () => cloudCall({ url: `/api/slugs/${encodeURIComponent(slug)}`, schema: SlugCheck }),
    enabled: !!slug,
    staleTime: 30_000,
    retry: false,
  })
}

export function useCreateOrg() {
  return useMutation({
    mutationFn: (body: { name: string; slug: string }) => cloudCall({ url: '/api/orgs', schema: Made, init: { method: 'POST', body: JSON.stringify(body) } }),
  })
}

export function useStatus(slug: string) {
  return useQuery({
    queryKey: cloudStatusKey(slug),
    queryFn: () => cloudCall({ url: `/api/orgs/${encodeURIComponent(slug)}/status`, schema: OrgStatus }),
    refetchInterval: (query) => query.state.data?.state === 'ready' || query.state.data?.state === 'failed' ? false : 1000,
  })
}

export function useWake(slug: string) {
  return useMutation({
    mutationFn: () => openhut.cloud({ url: `/api/orgs/${encodeURIComponent(slug)}/wake`, init: { method: 'POST' } }),
  })
}

export function useBilling() {
  return useQuery({ queryKey: CLOUD_BILLING_KEY, queryFn: () => cloudCall({ url: '/api/billing', schema: Billing }) })
}
