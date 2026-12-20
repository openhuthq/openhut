import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot } from '@openhut/common/bots/bot.ts'
import { Deleted, List } from '@openhut/common/api.ts'
import { TeamTemplate } from '@openhut/common/templates.ts'
import { request } from '@/lib/api-client'
import { BOTS_KEY, botKey, startFailedKey, TEMPLATES_KEY } from '@/lib/query-keys'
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

export function useTeamTemplates() {
  return useQuery({ queryKey: TEMPLATES_KEY, queryFn: async () => (await request({ schema: TEMPLATE_LIST, path: '/api/templates' })).data })
}

export function useCreateFromTemplate() {
  const client = useQueryClient()
  const keep = (bot: Bot) => {
    client.setQueryData(botKey(bot.id), bot)
    client.setQueryData<Bot[]>(BOTS_KEY, (bots) => bots && [...bots.filter((each) => each.id !== bot.id), bot])
  }
  return useMutation({
    mutationFn: ({ template, shared, customize }: Make) => {
      const text = template.kickoff
      const taken = client.getQueryData<Bot[]>(BOTS_KEY)?.map((bot) => bot.name) ?? []
      return launch({
        create: () => request({ schema: Bot, path: '/api/bots', method: 'POST', body: { name: freeName({ name: template.name, taken }), instructions: template.instructions, ...template.face && { face: template.face }, summary: template.summary, profile: template.id, shared } }),
        show: (bot) => {
          if (customize) holdKickoff({ botId: bot.id, text: text ?? '' })
          keep(bot)
          highlight(bot.id)
          navigate(botPath({ botId: bot.id, dialog: customize ? 'customize' : undefined, detail: customize ? 'draft' : undefined }))
        },
        start: (bot) => request({ schema: Bot, path: `/api/bots/${encodeURIComponent(bot.id)}`, method: 'PATCH', body: { wanted: 'running' } }).then(keep),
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
  const client = useQueryClient()
  return useMutation({
    mutationFn: (bot: Bot) => request({ schema: TeamTemplate, path: '/api/templates', method: 'POST', body: { agent: bot.id, face: bot.face ?? JSON.stringify(lookOf(bot)) } }),
    onSuccess: (shared) => client.setQueryData<TeamTemplate[]>(TEMPLATES_KEY, (list) => list && [shared, ...list.filter((each) => each.id !== shared.id)]),
  })
}

export function useRemoveTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: TEMPLATE_DELETED, path: `/api/templates/${encodeURIComponent(id)}`, method: 'DELETE' }),
    onSuccess: ({ id }) => client.setQueryData<TeamTemplate[]>(TEMPLATES_KEY, (list) => list?.filter((each) => each.id !== id)),
  })
}
