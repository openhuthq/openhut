import { useEffect } from 'react'
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { Deleted } from '@openhut/common/api.ts'
import { Bot, type CreateBot, type UpdateBot } from '@openhut/common/bots/bot.ts'
import { localFace } from '@/components/bot-face'
import { client } from '@/db/client'
import { connections, grants } from '@/db/connections'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { BASE, withoutBase } from '@/lib/base'
import { openhut } from '@/lib/openhut'
import { BOT_KEY, botKey } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { notice } from '@/lib/toast'
import { keepBots, useWaking, wakingBots } from '@/lib/waking'

const DELETED_BOT = Deleted('agent')
const WAKE_EVERY_MS = 60_000

const pathOf = (botId: string) => `/api/bots/${encodeURIComponent(botId)}`

export const botQuery = (botId: string) => queryOptions({
  queryKey: botKey(botId),
  queryFn: async () => {
    const bot = await request({ schema: Bot, of: botId, path: pathOf(botId) })
    void bots.seen(bot)
    return bot
  },
})

const list = defineStore<Bot>({
  name: 'bots',
  load: async () => {
    const found = await openhut.agents.list()
    keepBots({ bots: found, base: BASE })
    return found
  },
  one: (botId) => client.fetchQuery(botQuery(botId)),
})

export const bots = {
  ...list,
  again: () => Promise.all([list.again(), client.invalidateQueries({ queryKey: BOT_KEY })]),
}

export async function putBot(bot: Bot) {
  client.setQueryData(botKey(bot.id), bot)
  await bots.put(bot)
}

export function useBots() {
  const cloud = useWaking()
  return bots.use('all', { placeholderData: cloud ? () => wakingBots({ cloud, base: BASE }) : undefined })
}

export function useBot(botId: string) {
  const cloud = useWaking()
  const found = useQuery({
    ...botQuery(botId),
    placeholderData: () => bots.read()?.find((each) => each.id === botId) ?? (cloud ? wakingBots({ cloud, base: BASE }).find((each) => each.id === botId) : undefined),
  }, client)
  return { ...found, data: bots.useShown(found.data) }
}

export function useCreateBot() {
  return bots.useChange({
    send: (body: CreateBot) => request({ schema: Bot, path: '/api/bots', method: 'POST', body }),
    after: (bot) => {
      client.setQueryData(botKey(bot.id), bot)
      navigate(`/bots/${encodeURIComponent(bot.id)}`)
    },
  })
}

export function useUpdateBot(botId: string) {
  return bots.useChange({
    to: (body: UpdateBot) => ({ id: botId, patch: body.computerId === undefined ? body : {} }),
    send: (body) => request({ schema: Bot, of: botId, path: pathOf(botId), method: 'PATCH', body }),
    after: (bot) => client.setQueryData(botKey(botId), bot),
  })
}

export function useRetryApply(botId: string) {
  return useMutation({
    mutationFn: () => request({ schema: Bot, of: botId, path: `${pathOf(botId)}/applies`, method: 'POST' }),
    onSuccess: putBot,
  })
}

export function useDeleteBot(botId: string) {
  return bots.useChange({
    to: () => ({ id: botId, patch: null }),
    send: () => {
      if (withoutBase(location.pathname).split('/')[2] === encodeURIComponent(botId)) navigate('/', true)
      return request({ schema: DELETED_BOT, of: botId, path: pathOf(botId), method: 'DELETE' }).then(() => null)
    },
    after: () => {
      client.removeQueries({ queryKey: botKey(botId) })
      void grants.again()
      void connections.again()
    },
    onError: () => notice({ title: 'Couldn’t delete the bot', note: 'It’s back on the list. Try again.', failure: true }),
  })
}

const sharedFaces = new Set<string>()

export function useShareLocalFaces(shown: Bot[] | undefined) {
  useEffect(() => {
    for (const bot of shown ?? []) {
      const face = !bot.face && bot.canEdit && !sharedFaces.has(bot.id) ? localFace(bot.id) : null
      if (!face) continue
      sharedFaces.add(bot.id)
      void request({ schema: Bot, of: bot.id, path: pathOf(bot.id), method: 'PATCH', body: { face } }).then(bots.put, () => undefined)
    }
  }, [shown])
}

const woken = new Map<string, number>()

export function wakeBot({ botId, now = Date.now() }: { botId: string; now?: number }): Promise<unknown> {
  if (now - (woken.get(botId) ?? -Infinity) < WAKE_EVERY_MS) return Promise.resolve()
  woken.set(botId, now)
  return request({ schema: Bot, of: botId, path: pathOf(botId), method: 'PATCH', body: { awake: true } }).catch((error: unknown) => {
    woken.delete(botId)
    throw error
  })
}
