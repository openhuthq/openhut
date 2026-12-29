import { queryOptions } from '@tanstack/react-query'
import { BotFace } from '@openhut/common/bots/face.ts'
import { request } from '@/lib/api-client'
import { botFaceKey } from '@/lib/query-keys'

export const botFaceQuery = (botId: string) => queryOptions({ queryKey: botFaceKey(botId), queryFn: () => request({ schema: BotFace, path: `/api/bots/${botId}/face` }), staleTime: Infinity, meta: { unseen: true } })

export function saveBotFace({ botId, png }: { botId: string; png: string }) {
  return request({ schema: BotFace, path: `/api/bots/${botId}/face`, method: 'PUT', body: { png } })
}
