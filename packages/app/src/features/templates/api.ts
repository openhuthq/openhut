import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Agent, Grant } from '@openhut/common/agents/agent.ts'
import { Connection } from '@openhut/common/connections/connection.ts'
import { List } from '@openhut/common/api.ts'
import { request } from '@/lib/api-client'
import { AGENTS_KEY, agentKey, CONNECTIONS_KEY } from '@/lib/query-keys'
import { saveTeamTemplate } from '@/lib/team-templates'
import type { OpenHutAgent } from '@/lib/openhut'
import { agentPath } from '@/config/paths'
import { highlight } from '@/lib/highlight'
import { lookOf } from '@/components/agent-face'
import { navigate } from '@/lib/router'
import { freeName, type Template } from '@/features/templates/catalog'

const GRANT_LIST = List(Grant)
const CONNECTION_LIST = List(Connection)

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

export function useShareAsTemplate() {
  const client = useQueryClient()
  return async ({ agent, by }: { agent: OpenHutAgent; by: string }) => {
    const grants = await request({ schema: GRANT_LIST, path: `/api/grants?${new URLSearchParams({ agentId: agent.id })}` }).then((page) => page.data)
    const connections: Connection[] = client.getQueryData<Connection[]>(CONNECTIONS_KEY) ?? await request({ schema: CONNECTION_LIST, path: '/api/connections' }).then((page) => page.data)
    const needs = [...new Set(grants.flatMap((grant) => connections.find((each) => each.id === grant.connectionId)?.kind ?? []))]
    saveTeamTemplate({ id: `team_${agent.id}`, name: agent.name, face: agent.face ?? JSON.stringify(lookOf(agent)), summary: agent.about, instructions: agent.instructions, needs, by, at: new Date().toISOString() })
  }
}
