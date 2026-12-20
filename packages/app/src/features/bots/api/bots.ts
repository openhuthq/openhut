import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { Deleted } from '@openhut/common/api.ts'
import { Bot, type CreateBot } from '@openhut/common/bots/bot.ts'
import { BotFace } from '@openhut/common/bots/face.ts'
import { request } from '@/lib/api-client'
import { botFaceKey, BOTS_KEY, botKey, CONNECTIONS_KEY, GRANTS_KEY } from '@/lib/query-keys'
import { navigate } from '@/lib/router'

const DELETED_BOT = Deleted('agent')

export function useCreateBot() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateBot) => request({ schema: Bot, path: '/api/bots', method: 'POST', body }),
    onSuccess: (bot) => {
      client.setQueryData(botKey(bot.id), bot)
      client.setQueryData<Bot[]>(BOTS_KEY, (bots) => bots && [...bots, bot])
      navigate(`/bots/${encodeURIComponent(bot.id)}`)
    },
  })
}

export function useDeleteBot(botId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request({ schema: DELETED_BOT, of: botId, path: botPath(botId), method: 'DELETE' }),
    onSuccess: () => {
      navigate('/')
      client.removeQueries({ queryKey: botKey(botId) })
      client.setQueryData<Bot[]>(BOTS_KEY, (bots) => bots?.filter((bot) => bot.id !== botId))
      void client.invalidateQueries({ queryKey: GRANTS_KEY })
      void client.invalidateQueries({ queryKey: CONNECTIONS_KEY })
    },
  })
}

function botPath(botId: string) {
  return `/api/bots/${encodeURIComponent(botId)}`
}

export const botFaceQuery = (botId: string) => queryOptions({ queryKey: botFaceKey(botId), queryFn: () => request({ schema: BotFace, path: `/api/bots/${botId}/face` }), staleTime: Infinity })

export function saveBotFace({ botId, png }: { botId: string; png: string }) {
  return request({ schema: BotFace, path: `/api/bots/${botId}/face`, method: 'PUT', body: { png } })
}
