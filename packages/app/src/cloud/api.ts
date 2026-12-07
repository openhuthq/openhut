import * as z from 'zod/mini'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Billing, CloudError, CloudMe, SlugCheck, cloudCall } from '@/lib/cloud'
import { CLOUD_BILLING_KEY, CLOUD_KEY, cloudSlugKey } from '@/lib/query-keys'

const Made = z.object({ slug: z.string() })

export function useMe() {
  return useQuery({
    queryKey: CLOUD_KEY,
    queryFn: () => cloudCall({ url: '/api/cloud/me', schema: CloudMe }).catch((error: unknown) => {
      if (error instanceof CloudError && error.status === 401) return null
      throw error
    }),
    retry: false,
  })
}

export function useSlug(slug: string) {
  return useQuery({
    queryKey: cloudSlugKey(slug),
    queryFn: () => cloudCall({ url: `/api/cloud/slugs/${encodeURIComponent(slug)}`, schema: SlugCheck }),
    enabled: !!slug,
    staleTime: 30_000,
    retry: false,
  })
}

export function useCreateOrg() {
  return useMutation({
    mutationFn: (body: { name: string; slug: string }) => cloudCall({ url: '/api/cloud/orgs', schema: Made, init: { method: 'POST', body: JSON.stringify(body) } }),
  })
}

export function useBilling() {
  return useQuery({ queryKey: CLOUD_BILLING_KEY, queryFn: () => cloudCall({ url: '/api/cloud/billing', schema: Billing }) })
}
