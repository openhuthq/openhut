import { useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { request } from '@/lib/api-client'

export const app = {
  id: z.string(),
  bot: z.string(),
  title: z.string(),
  version: z.number(),
  live: z.nullable(z.number()),
}
const directory = z.object({
  base: z.nullable(z.string()),
  apps: z.array(z.object({ ...app, artifact: z.optional(z.string()), slug: z.string(), icon: z.nullable(z.string()) })),
})

export function useTeamApps(enabled = true) {
  return useQuery({
    queryKey: ['team-apps'],
    enabled,
    queryFn: () => request({ schema: directory, path: '/api/team-apps/' }),
    retry: false,
    refetchOnWindowFocus: true,
  })
}

export type TeamApp = z.infer<typeof directory>['apps'][number]

export function useAppForPage(id?: string) {
  const { data } = useTeamApps(!!id)
  return id ? data?.apps.find(app => app.artifact === id) : undefined
}
