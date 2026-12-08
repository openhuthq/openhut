import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Agent } from '@openhut/common/agents/agent.ts'
import { Deleted, List } from '@openhut/common/api.ts'
import { TeamTemplate } from '@openhut/common/templates.ts'
import { request } from '@/lib/api-client'
import { AGENTS_KEY, agentKey, TEMPLATES_KEY } from '@/lib/query-keys'
import type { OpenHutAgent } from '@/lib/openhut'
import { holdKickoff, kickoff } from '@/lib/kickoff'
import { agentPath } from '@/config/paths'
import { highlight } from '@/lib/highlight'
import { lookOf } from '@/components/agent-face'
import { navigate } from '@/lib/router'
import { freeName, type Template } from '@/features/templates/catalog'

const TEMPLATE_LIST = List(TeamTemplate)
const TEMPLATE_DELETED = Deleted('template')

export type Make = { template: Template; shared: boolean; customize?: boolean }

export function useTeamTemplates() {
  return useQuery({ queryKey: TEMPLATES_KEY, queryFn: async () => (await request({ schema: TEMPLATE_LIST, path: '/api/templates' })).data })
}

export function useCreateFromTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ template, shared, customize }: Make) => {
      const taken = client.getQueryData<OpenHutAgent[]>(AGENTS_KEY)?.map((agent) => agent.name) ?? []
      const made = await request({ schema: Agent, path: '/api/agents', method: 'POST', body: { name: freeName({ name: template.name, taken }), instructions: template.instructions, ...template.face && { face: template.face }, summary: template.summary, profile: template.id, shared } })
      const running = await request({ schema: Agent, path: `/api/agents/${encodeURIComponent(made.id)}`, method: 'PATCH', body: { wanted: 'running' } })
      if (template.kickoff && customize) holdKickoff({ agentId: made.id, text: template.kickoff })
      else if (template.kickoff) void kickoff({ agentId: made.id, text: template.kickoff })
      return running
    },
    onSuccess: (agent, { customize }) => {
      client.setQueryData(agentKey(agent.id), agent)
      client.setQueryData<OpenHutAgent[]>(AGENTS_KEY, (agents) => agents && [...agents, { ...agent, computer: agent.runsOn ?? 'here', online: true }])
      highlight(agent.id)
      navigate(agentPath({ agentId: agent.id, dialog: customize ? 'customize' : undefined, detail: customize ? 'draft' : undefined }))
    },
  })
}

export function useShareAsTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (agent: OpenHutAgent) => request({ schema: TeamTemplate, path: '/api/templates', method: 'POST', body: { agent: agent.id, face: agent.face ?? JSON.stringify(lookOf(agent)) } }),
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
