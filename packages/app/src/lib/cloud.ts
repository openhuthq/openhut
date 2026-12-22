import * as z from 'zod/mini'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { request } from '@/lib/api-client'
import { openhut } from '@/lib/openhut'
import { useCloudUrl } from '@/db/setup'
import { CLOUD_KEY, CREDITS_KEY, USAGE_KEY } from '@/lib/query-keys'

const Org = z.object({ slug: z.string(), name: z.string(), owner: z.optional(z.boolean()) })
export type Org = z.infer<typeof Org>

export const CloudMe = z.object({
  email: z.string(),
  name: z.string(),
  orgs: z.array(Org),
  waiting: z.optional(z.boolean()),
  suggestion: z.object({ name: z.string(), slug: z.string() }),
})
export type CloudMe = z.infer<typeof CloudMe>

export const SlugCheck = z.object({ available: z.boolean(), reason: z.optional(z.enum(['taken', 'reserved', 'invalid'])), slug: z.string() })
export type SlugCheck = z.infer<typeof SlugCheck>

const Balance = z.object({ granted: z.number(), used: z.number(), left: z.number() })
export class CloudError extends Error {
  readonly status: number

  constructor({ message, status }: { message: string; status: number }) {
    super(message)
    this.status = status
  }
}

export async function cloudCall<T>({ url, schema, init }: { url: string; schema: z.ZodMiniType<T>; init?: RequestInit }): Promise<T> {
  const response = await openhut.cloud({ url, init })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new CloudError({ status: response.status, message: (body as { error?: { message?: string } } | null)?.error?.message ?? 'OpenHut Cloud didn’t answer. Try again.' })
  return z.parse(schema, body)
}

export function useCloud() {
  const cloudUrl = useCloudUrl()
  return useQuery({ queryKey: CLOUD_KEY, queryFn: () => cloudCall({ url: `${cloudUrl}/api/cloud/me`, schema: CloudMe }), enabled: !!cloudUrl, retry: (count, error) => count < 2 && !(error instanceof CloudError && error.status === 401), staleTime: 60_000 })
}

export function useCredits() {
  const cloudUrl = useCloudUrl()
  return useQuery({ queryKey: CREDITS_KEY, queryFn: () => request({ schema: Balance, path: '/api/credits' }), enabled: !!cloudUrl, staleTime: 60_000, retry: false })
}

export function useTopUpInterest() {
  return useMutation({
    mutationFn: () => request({ schema: z.object({ recorded: z.literal(true) }), path: '/api/credits/top-up-interest', method: 'POST' }),
    retry: false,
  })
}

export function useEnableCredits() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: CREDITS_KEY,
    mutationFn: () => request({ schema: Balance, path: '/api/credits', method: 'POST' }),
    retry: false,
    onSuccess: (balance) => client.setQueryData(CREDITS_KEY, balance),
    onError: () => client.invalidateQueries({ queryKey: CREDITS_KEY }),
    onSettled: () => client.invalidateQueries({ queryKey: USAGE_KEY }),
  })
}

export function orgUrl({ cloudUrl, slug }: { cloudUrl: string; slug: string }): string {
  return `${cloudUrl}/${slug}/`
}
