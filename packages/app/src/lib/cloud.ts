import * as z from 'zod/mini'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { openhut } from '@/lib/openhut'
import { useCloudUrl } from '@/lib/queries/setup'
import { CLOUD_KEY, CREDITS_OUT_KEY } from '@/lib/query-keys'

const Org = z.object({ slug: z.string(), name: z.string(), state: z.string() })
export type Org = z.infer<typeof Org>

export const CloudMe = z.object({
  email: z.string(),
  name: z.string(),
  approved: z.boolean(),
  balance: z.number(),
  orgs: z.array(Org),
  suggestion: z.object({ name: z.string(), slug: z.string() }),
})
export type CloudMe = z.infer<typeof CloudMe>

export const SlugCheck = z.object({ available: z.boolean(), reason: z.optional(z.enum(['taken', 'reserved', 'invalid'])), slug: z.string() })
export type SlugCheck = z.infer<typeof SlugCheck>

export const OrgStatus = z.object({
  state: z.enum(['asleep', 'starting', 'ready', 'failed']),
  steps: z.array(z.object({ label: z.string(), done: z.boolean() })),
  error: z.optional(z.string()),
})
export type OrgStatus = z.infer<typeof OrgStatus>

export const Billing = z.object({ balance: z.number(), total: z.number(), byOrg: z.array(z.object({ slug: z.string(), name: z.string(), usd: z.number() })) })
export type Billing = z.infer<typeof Billing>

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
  return useQuery({ queryKey: CLOUD_KEY, queryFn: () => cloudCall({ url: `${cloudUrl}/api/me`, schema: CloudMe }), enabled: !!cloudUrl, staleTime: 60_000, retry: false })
}

export function orgUrl({ cloudUrl, slug }: { cloudUrl: string; slug: string }): string {
  return `${cloudUrl}/${slug}/`
}

export function billingUrl(cloudUrl: string): string {
  return `${cloudUrl}/billing`
}

export function useCreditsOut(): boolean {
  return useQuery({ queryKey: CREDITS_OUT_KEY, queryFn: () => false, staleTime: Infinity, gcTime: Infinity }).data ?? false
}

export function creditsRanOut(client: QueryClient): void {
  client.setQueryData(CREDITS_OUT_KEY, true)
  void client.invalidateQueries({ queryKey: CLOUD_KEY })
}
