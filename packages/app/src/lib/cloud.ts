import * as z from 'zod/mini'
import { useMutation, useQuery } from '@tanstack/react-query'
import { openhut } from '@/lib/openhut'
import { useCloudUrl } from '@/lib/queries/setup'
import { CLOUD_KEY } from '@/lib/query-keys'

export const LOW_CREDITS = 0.5

const Organization = z.object({ id: z.string(), name: z.string(), url: z.string(), website: z._default(z.nullable(z.string()), null) })
export type Organization = z.infer<typeof Organization>

const CloudAccount = z.object({
  balance: z.number(),
  organizations: z.array(Organization),
  owned: z.number(),
  ownLimit: z.number(),
})
export type CloudAccount = z.infer<typeof CloudAccount>

const Created = z.object({ url: z.string() })

async function call<T>({ url, schema, init }: { url: string; schema: z.ZodMiniType<T>; init?: RequestInit }): Promise<T> {
  const response = await openhut.cloud({ url, init })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new Error((body as { error?: { message?: string } } | null)?.error?.message ?? 'OpenHut Cloud didn’t answer. Try again.')
  return z.parse(schema, body)
}

export function useCloud() {
  const cloudUrl = useCloudUrl()
  return useQuery({ queryKey: CLOUD_KEY, queryFn: () => call({ url: `${cloudUrl}/api/me`, schema: CloudAccount }), enabled: !!cloudUrl, staleTime: 60_000, retry: false })
}

export function useCreateOrganization() {
  const cloudUrl = useCloudUrl()
  return useMutation({
    mutationFn: (name: string) => call({ url: `${cloudUrl}/api/organizations`, schema: Created, init: { method: 'POST', body: JSON.stringify({ name }) } }),
    onSuccess: ({ url }) => location.assign(url),
  })
}

export function billingUrl(cloudUrl: string): string {
  return `${cloudUrl}/billing`
}

export function creditsState({ balance, model }: { balance: number | undefined; model: string }): 'out' | 'low' | undefined {
  if (balance === undefined || !model.startsWith('openrouter:')) return undefined
  if (balance <= 0) return 'out'
  return balance < LOW_CREDITS ? 'low' : undefined
}

export function dollars(value: number): string {
  return `$${Math.max(0, value).toFixed(2)}`
}
