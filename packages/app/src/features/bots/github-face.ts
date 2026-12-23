import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FACE_SIZE } from '@openhut/common/bots/face.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { lookOf } from '@/components/bot-face'
import { avatarPng } from '@/components/creature'
import { botFaceQuery, saveBotFace } from '@/features/bots/api/bots'

export function useGitHubFace(bot: Bot) {
  const client = useQueryClient()
  const face = botFaceQuery(bot.id)
  const saved = useQuery(face).data
  useEffect(() => {
    if (!saved) return
    let gone = false
    void avatarPng(lookOf(bot), FACE_SIZE).then(async (png) => {
      const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(atob(png), (char) => char.charCodeAt(0))))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
      if (gone || sha === saved.sha256) return
      client.setQueryData(face.queryKey, await saveBotFace({ botId: bot.id, png }))
    }).catch(() => undefined)
    return () => { gone = true }
  }, [saved?.sha256, bot.id, bot.face, bot.instructions])
}
