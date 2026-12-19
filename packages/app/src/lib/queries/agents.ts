import { useEffect } from 'react'
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { Agent, type UpdateAgent } from '@openhut/common/agents/agent.ts'
import { openhut } from '@/lib/openhut'
import { request } from '@/lib/api-client'
import { AGENTS_KEY, agentKey } from '@/lib/query-keys'
import { localFace } from '@/components/agent-face'
import { withPending } from '@/lib/queries/pending'
import { keepAgents, useWaking, wakingAgents } from '@/lib/waking'
import { BASE } from '@/lib/base'

export function useAgents() {
  const cloud = useWaking()
  const agents = useQuery({
    queryKey: AGENTS_KEY,
    queryFn: async () => {
      const list = await openhut.agents.list()
      keepAgents({ agents: list, base: BASE })
      return list
    },
    placeholderData: cloud ? () => wakingAgents({ cloud, base: BASE }) : undefined,
  })
  const pending = useMutationState({ filters: { mutationKey: [UPDATE], status: 'pending' }, select: (mutation) => ({ id: String(mutation.options.mutationKey?.[1]), body: mutation.state.variables as UpdateAgent }) })
  return { ...agents, data: withPending({ agents: agents.data, pending: pending.filter(({ body }) => body.computerId === undefined) }) }
}

const UPDATE = 'agent-update'

const sharedFaces = new Set<string>()

export function useShareLocalFaces(agents: Agent[] | undefined) {
  const client = useQueryClient()
  useEffect(() => {
    for (const agent of agents ?? []) {
      const face = !agent.face && agent.canEdit && !sharedFaces.has(agent.id) ? localFace(agent.id) : null
      if (face) sharedFaces.add(agent.id)
      if (face) void request({ schema: Agent, of: agent.id, path: agentPath(agent.id), method: 'PATCH', body: { face } })
        .then((saved) => client.setQueryData<Agent[]>(AGENTS_KEY, (list) => list?.map((each) => each.id === saved.id ? { ...each, face: saved.face } : each)), () => undefined)
    }
  }, [agents, client])
}

export function useAgent(agentId: string) {
  const client = useQueryClient()
  const cloud = useWaking()
  return useQuery({
    queryKey: agentKey(agentId),
    queryFn: async () => {
      const agent = await request({ schema: Agent, of: agentId, path: agentPath(agentId) })
      client.setQueryData<Agent[]>(AGENTS_KEY, (list) => list?.map((each) => each.id === agent.id ? { ...each, status: agent.status, health: agent.health, healthDetail: agent.healthDetail } : each))
      return agent
    },
    placeholderData: () => client.getQueryData<Agent[]>(AGENTS_KEY)?.find((each) => each.id === agentId) ?? (cloud ? wakingAgents({ cloud, base: BASE }).find((each) => each.id === agentId) : undefined),
  })
}

export function useUpdateAgent(agentId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: [UPDATE, agentId],
    mutationFn: (body: UpdateAgent) => request({ schema: Agent, of: agentId, path: agentPath(agentId), method: 'PATCH', body }),
    onMutate: async (body) => {
      if (body.computerId !== undefined) return
      await Promise.all([client.cancelQueries({ queryKey: AGENTS_KEY, exact: true }), client.cancelQueries({ queryKey: agentKey(agentId) })])
      client.setQueryData<Agent>(agentKey(agentId), (agent) => agent && { ...agent, ...body })
      client.setQueryData<Agent[]>(AGENTS_KEY, (agents) => agents?.map((each) => each.id === agentId ? { ...each, ...body } : each))
    },
    onError: () => client.invalidateQueries({ queryKey: AGENTS_KEY }),
    onSuccess: (agent) => {
      client.setQueryData(agentKey(agent.id), agent)
      client.setQueryData<Agent[]>(AGENTS_KEY, (agents) => agents?.map((each) => each.id === agent.id ? { ...each, ...agent } : each))
    },
  })
}

export function useRetryApply(agentId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request({ schema: Agent, of: agentId, path: `${agentPath(agentId)}/applies`, method: 'POST' }),
    onSuccess: (agent) => {
      client.setQueryData(agentKey(agent.id), agent)
      client.setQueryData<Agent[]>(AGENTS_KEY, (agents) => agents?.map((each) => each.id === agent.id ? { ...each, ...agent } : each))
    },
  })
}

function agentPath(agentId: string) {
  return `/api/agents/${encodeURIComponent(agentId)}`
}

const WAKE_EVERY_MS = 60_000
const woken = new Map<string, number>()

export function wakeAgent({ agentId, now = Date.now() }: { agentId: string; now?: number }): Promise<unknown> {
  if (now - (woken.get(agentId) ?? -Infinity) < WAKE_EVERY_MS) return Promise.resolve()
  woken.set(agentId, now)
  return request({ schema: Agent, of: agentId, path: agentPath(agentId), method: 'PATCH', body: { awake: true } }).catch((error: unknown) => {
    woken.delete(agentId)
    throw error
  })
}
