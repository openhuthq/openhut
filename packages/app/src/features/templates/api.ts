import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Agent } from '@openhut/common/agents/agent.ts'
import { request } from '@/lib/api-client'
import { AGENTS_KEY, agentKey } from '@/lib/query-keys'
import type { OpenHutAgent } from '@/lib/openhut'
import { agentPath } from '@/config/paths'
import { highlight } from '@/lib/highlight'
import { navigate } from '@/lib/router'
import { freeName, type Template } from '@/features/templates/catalog'

export type Make = { template: Template; shared: boolean; customize?: boolean }

export function useCreateFromTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ template, shared }: Make) => {
      const taken = client.getQueryData<OpenHutAgent[]>(AGENTS_KEY)?.map((agent) => agent.name) ?? []
      const made = await request({ schema: Agent, path: '/api/agents', method: 'POST', body: { name: freeName({ name: template.name, taken }), instructions: template.instructions, face: template.face, summary: template.summary, shared } })
      return request({ schema: Agent, path: `/api/agents/${encodeURIComponent(made.id)}`, method: 'PATCH', body: { wanted: 'running' } })
    },
    onSuccess: (agent, { customize }) => {
      client.setQueryData(agentKey(agent.id), agent)
      client.setQueryData<OpenHutAgent[]>(AGENTS_KEY, (agents) => agents && [...agents, { ...agent, computer: agent.runsOn ?? 'here', online: true }])
      highlight(agent.id)
      navigate(agentPath({ agentId: agent.id, dialog: customize ? 'customize' : undefined }))
    },
  })
}
