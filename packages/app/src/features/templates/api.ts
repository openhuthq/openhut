import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot } from '@openhut/common/bots/bot.ts'
import { Deleted, List } from '@openhut/common/api.ts'
import { TeamTemplate } from '@openhut/common/templates.ts'
import { request } from '@/lib/api-client'
import { botKey, startFailedKey } from '@/lib/query-keys'
import { bots, putBot } from '@/db/bots'
import { defineStore } from '@/db/store'
import { holdKickoff, kickoff } from '@/lib/kickoff'
import { botPath } from '@/config/paths'
import { highlight } from '@/lib/highlight'
import { lookOf } from '@/components/bot-face'
import { navigate } from '@/lib/router'
import { launch } from '@/features/templates/launch'
import { freeName, type Template } from '@/features/templates/catalog'

const TEMPLATE_LIST = List(TeamTemplate)
const TEMPLATE_DELETED = Deleted('template')

export type Make = { template: Template; shared: boolean; customize?: boolean }

export const templates = defineStore<TeamTemplate>({
  name: 'templates',
  order: (a, b) => b.createdAt.localeCompare(a.createdAt),
  load: async () => (await request({ schema: TEMPLATE_LIST, path: '/api/templates' })).data,
})

export function useTeamTemplates() {
  return templates.use()
}

export function useCreateFromTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ template, shared, customize }: Make) => {
      const text = template.kickoff
      const taken = bots.read()?.map((bot) => bot.name) ?? []
      return launch({
        create: () => request({ schema: Bot, path: '/api/bots', method: 'POST', body: { name: freeName({ name: template.name, taken }), instructions: template.instructions, ...template.face && { face: template.face }, summary: template.summary, profile: template.id, shared } }),
        show: (bot) => {
          if (customize) holdKickoff({ botId: bot.id, text: text ?? '' })
          void putBot(bot)
          highlight(bot.id)
          navigate(botPath({ botId: bot.id, dialog: customize ? 'customize' : undefined, detail: customize ? 'draft' : undefined }))
        },
        start: (bot) => request({ schema: Bot, path: `/api/bots/${encodeURIComponent(bot.id)}`, method: 'PATCH', body: { wanted: 'running' } }).then(putBot),
        kickoff: (bot) => {
          if (!customize && text) void kickoff({ botId: bot.id, text })
        },
        failed: (_error, bot) => {
          client.setQueryData(startFailedKey(bot.id), true)
          void client.invalidateQueries({ queryKey: botKey(bot.id) })
        },
      })
    },
  })
}

export function useShareAsTemplate() {
  return templates.useChange({ send: (bot: Bot) => request({ schema: TeamTemplate, path: '/api/templates', method: 'POST', body: { agent: bot.id, face: bot.face ?? JSON.stringify(lookOf(bot)) } }) })
}

export function useRemoveTemplate() {
  return useMutation({
    mutationFn: (id: string) => request({ schema: TEMPLATE_DELETED, path: `/api/templates/${encodeURIComponent(id)}`, method: 'DELETE' }),
    onSuccess: ({ id }) => templates.drop(id),
  })
}
