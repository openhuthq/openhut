import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Agent } from '@openhut/common/agents/agent.ts'
import { Deleted, List } from '@openhut/common/api.ts'
import { TeamTemplate } from '@openhut/common/templates.ts'
import { request } from '@/lib/api-client'
import { AGENTS_KEY, agentKey, startFailedKey, TEMPLATES_KEY } from '@/lib/query-keys'
import { holdKickoff, kickoff } from '@/lib/kickoff'
import { agentPath } from '@/config/paths'
import { highlight } from '@/lib/highlight'
import { lookOf } from '@/components/agent-face'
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
  const keep = (agent: Agent) => {
    client.setQueryData(agentKey(agent.id), agent)
    client.setQueryData<Agent[]>(AGENTS_KEY, (agents) => agents && [...agents.filter((each) => each.id !== agent.id), agent])
  }
  return useMutation({
    mutationFn: ({ template, shared, customize }: Make) => {
      const text = template.kickoff
      const taken = client.getQueryData<Agent[]>(AGENTS_KEY)?.map((agent) => agent.name) ?? []
      return launch({
        create: () => request({ schema: Agent, path: '/api/agents', method: 'POST', body: { name: freeName({ name: template.name, taken }), instructions: template.instructions, ...template.face && { face: template.face }, summary: template.summary, profile: template.id, shared } }),
        show: (agent) => {
          if (customize) holdKickoff({ agentId: agent.id, text: text ?? '' })
          keep(agent)
          highlight(agent.id)
          navigate(agentPath({ agentId: agent.id, dialog: customize ? 'customize' : undefined, detail: customize ? 'draft' : undefined }))
        },
        start: (agent) => request({ schema: Agent, path: `/api/agents/${encodeURIComponent(agent.id)}`, method: 'PATCH', body: { wanted: 'running' } }).then(keep),
        kickoff: (agent) => {
          if (!customize && text) void kickoff({ agentId: agent.id, text })
        },
        failed: (_error, agent) => {
          client.setQueryData(startFailedKey(agent.id), true)
          void client.invalidateQueries({ queryKey: agentKey(agent.id) })
        },
      })
    },
  })
}

export function useShareAsTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (agent: Agent) => request({ schema: TeamTemplate, path: '/api/templates', method: 'POST', body: { agent: agent.id, face: agent.face ?? JSON.stringify(lookOf(agent)) } }),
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
