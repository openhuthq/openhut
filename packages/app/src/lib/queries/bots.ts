import { useEffect } from 'react'
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, type UpdateBot } from '@openhut/common/bots/bot.ts'
import { openhut } from '@/lib/openhut'
import { request } from '@/lib/api-client'
import { BOTS_KEY, botKey } from '@/lib/query-keys'
import { localFace } from '@/components/bot-face'
import { withPending } from '@/lib/queries/pending'
import { keepBots, useWaking, wakingBots } from '@/lib/waking'
import { BASE } from '@/lib/base'

export function useBots() {
  const cloud = useWaking()
  const bots = useQuery({
    queryKey: BOTS_KEY,
    queryFn: async () => {
      const list = await openhut.agents.list()
      keepBots({ bots: list, base: BASE })
      return list
    },
    placeholderData: cloud ? () => wakingBots({ cloud, base: BASE }) : undefined,
  })
  const pending = useMutationState({ filters: { mutationKey: [UPDATE], status: 'pending' }, select: (mutation) => ({ id: String(mutation.options.mutationKey?.[1]), body: mutation.state.variables as UpdateBot }) })
  return { ...bots, data: withPending({ bots: bots.data, pending: pending.filter(({ body }) => body.computerId === undefined) }) }
}

const UPDATE = 'bot-update'

const sharedFaces = new Set<string>()

export function useShareLocalFaces(bots: Bot[] | undefined) {
  const client = useQueryClient()
  useEffect(() => {
    for (const bot of bots ?? []) {
      const face = !bot.face && bot.canEdit && !sharedFaces.has(bot.id) ? localFace(bot.id) : null
      if (face) sharedFaces.add(bot.id)
      if (face) void request({ schema: Bot, of: bot.id, path: botPath(bot.id), method: 'PATCH', body: { face } })
        .then((saved) => client.setQueryData<Bot[]>(BOTS_KEY, (list) => list?.map((each) => each.id === saved.id ? { ...each, face: saved.face } : each)), () => undefined)
    }
  }, [bots, client])
}

export function useBot(botId: string) {
  const client = useQueryClient()
  const cloud = useWaking()
  return useQuery({
    queryKey: botKey(botId),
    queryFn: async () => {
      const bot = await request({ schema: Bot, of: botId, path: botPath(botId) })
      client.setQueryData<Bot[]>(BOTS_KEY, (list) => list?.map((each) => each.id === bot.id ? { ...each, status: bot.status, health: bot.health, healthDetail: bot.healthDetail } : each))
      return bot
    },
    placeholderData: () => client.getQueryData<Bot[]>(BOTS_KEY)?.find((each) => each.id === botId) ?? (cloud ? wakingBots({ cloud, base: BASE }).find((each) => each.id === botId) : undefined),
  })
}

export function useUpdateBot(botId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: [UPDATE, botId],
    mutationFn: (body: UpdateBot) => request({ schema: Bot, of: botId, path: botPath(botId), method: 'PATCH', body }),
    onMutate: async (body) => {
      if (body.computerId !== undefined) return
      await Promise.all([client.cancelQueries({ queryKey: BOTS_KEY, exact: true }), client.cancelQueries({ queryKey: botKey(botId) })])
      client.setQueryData<Bot>(botKey(botId), (bot) => bot && { ...bot, ...body })
      client.setQueryData<Bot[]>(BOTS_KEY, (bots) => bots?.map((each) => each.id === botId ? { ...each, ...body } : each))
    },
    onError: () => client.invalidateQueries({ queryKey: BOTS_KEY }),
    onSuccess: (bot) => {
      client.setQueryData(botKey(bot.id), bot)
      client.setQueryData<Bot[]>(BOTS_KEY, (bots) => bots?.map((each) => each.id === bot.id ? { ...each, ...bot } : each))
    },
  })
}

export function useRetryApply(botId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request({ schema: Bot, of: botId, path: `${botPath(botId)}/applies`, method: 'POST' }),
    onSuccess: (bot) => {
      client.setQueryData(botKey(bot.id), bot)
      client.setQueryData<Bot[]>(BOTS_KEY, (bots) => bots?.map((each) => each.id === bot.id ? { ...each, ...bot } : each))
    },
  })
}

function botPath(botId: string) {
  return `/api/bots/${encodeURIComponent(botId)}`
}

const WAKE_EVERY_MS = 60_000
const woken = new Map<string, number>()

export function wakeBot({ botId, now = Date.now() }: { botId: string; now?: number }): Promise<unknown> {
  if (now - (woken.get(botId) ?? -Infinity) < WAKE_EVERY_MS) return Promise.resolve()
  woken.set(botId, now)
  return request({ schema: Bot, of: botId, path: botPath(botId), method: 'PATCH', body: { awake: true } }).catch((error: unknown) => {
    woken.delete(botId)
    throw error
  })
}
