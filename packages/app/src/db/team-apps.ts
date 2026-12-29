import { mutationOptions, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Deleted } from '@openhut/common/api.ts'
import { client } from '@/db/client'
import { request } from '@/lib/api-client'
import { notice } from '@/lib/toast'

export const app = {
  id: z.string(),
  bot: z.string(),
  owner: z.nullable(z.object({ name: z.string(), email: z.string() })),
  title: z.string(),
  version: z.number(),
  live: z.nullable(z.number()),
}
const directory = z.object({
  base: z.nullable(z.string()),
  tokenPage: z.optional(z.string()),
  apps: z.array(z.object({ ...app, deployment: z.optional(z.enum(['domain', 'failed'])), release: z.optional(z.string()), artifact: z.optional(z.string()), slug: z.string(), icon: z.nullable(z.string()) })),
})
const assigned = z.object({ id: z.string(), bot: z.string() })
const KEY = ['team-apps']

export function useTeamApps(enabled = true, watch = false) {
  return useQuery({
    queryKey: KEY,
    enabled,
    queryFn: () => request({ schema: directory, path: '/api/team-apps/' }),
    refetchInterval: (q) => {
      if (q.state.data?.apps.some((app) => app.deployment === 'domain')) return 5000
      return watch && 30_000
    },
    refetchOnWindowFocus: true,
  })
}

type Directory = z.infer<typeof directory>
export const knownApp = (id: string) => client.getQueryData<Directory>(KEY)?.apps.find((app) => app.id === id)
export type TeamApp = Directory['apps'][number]

export const deletingApp = mutationOptions({
  networkMode: 'always',
  mutationFn: ({ id, release }: TeamApp) => request({ schema: Deleted('team_app'), path: '/api/team-apps/' + id, method: 'DELETE', body: { release } }),
  onSuccess: async ({ id }, { artifact }) => {
    await client.cancelQueries({ queryKey: KEY })
    client.setQueryData<Directory>(KEY, (data) => data && { ...data, apps: data.apps.filter((each) => each.id !== id) })
    client.removeQueries({ queryKey: ['team-app', id] })
    if (artifact) client.removeQueries({ queryKey: ['artifacts', artifact] })
  },
  onSettled: () => void client.invalidateQueries({ queryKey: KEY }),
})

export const unpublishingApp = mutationOptions({
  networkMode: 'always',
  mutationFn: ({ id, release, host }: Pick<TeamApp, 'id' | 'release'> & { host: string }) => request({ schema: z.object({ url: z.nullable(z.string()) }), path: '/api/team-apps/' + id + '/unpublish', method: 'POST', body: { release, host } }),
  onSettled: (_done, _error, { id }) => Promise.all([client.invalidateQueries({ queryKey: KEY }), client.invalidateQueries({ queryKey: ['team-app', id] })]),
})

export const assigning = ({ id, title }: TeamApp) => {
  const show = (bot: string) => client.setQueryData<Directory>(KEY, (data) => data && { ...data, apps: data.apps.map((each) => each.id === id ? { ...each, bot } : each) })
  return mutationOptions({
    scope: { id: 'team-app-bot-' + id },
    mutationFn: (bot: string) => request({ schema: assigned, path: '/api/team-apps/' + id, method: 'PATCH', body: { bot } }),
    onMutate: async (bot) => {
      await client.cancelQueries({ queryKey: KEY })
      const before = client.getQueryData<Directory>(KEY)?.apps.find((each) => each.id === id)?.bot
      show(bot)
      return before
    },
    onError: (error, _, before) => {
      if (before !== undefined) show(before)
      notice({ title, note: error.message, failure: true })
    },
    onSettled: () => void client.invalidateQueries({ queryKey: KEY }),
  })
}

export function useAppForPage(id?: string) {
  const { data } = useTeamApps(!!id)
  return id ? data?.apps.find(app => app.artifact === id) : undefined
}
