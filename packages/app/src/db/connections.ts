import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import { Grant } from '@openhut/common/bots/bot.ts'
import { BotTool, Connection, ConnectionEvent, ConnectionTool, type UpdateBotTools } from '@openhut/common/connections/connection.ts'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { openhut } from '@/lib/openhut'
import { botConnectionToolsKey, botEventsKey, connectionToolsKey } from '@/lib/query-keys'

const CONNECTION_LIST = List(Connection)
const GRANT_LIST = List(Grant)
const EVENT_LIST = List(ConnectionEvent)
const TOOL_LIST = List(ConnectionTool)
const BOT_TOOL_LIST = List(BotTool)
const DELETED_GRANT = Deleted('grant')
const EVENTS_PER_PAGE = '100'

export const connections = defineStore<Connection>({
  name: 'connections',
  load: async () => (await request({ schema: CONNECTION_LIST, path: '/api/connections' })).data,
})

export const grants = defineStore<Grant>({
  name: 'grants',
  load: async () => (await request({ schema: GRANT_LIST, path: '/api/connection-access' })).data,
})

export function useConnections() {
  return connections.use()
}

export function useGrants(filter: { agentId: string } | { connectionId: string }) {
  const found = grants.use()
  const [field, id] = 'agentId' in filter ? ['agentId' as const, filter.agentId] : ['connectionId' as const, filter.connectionId]
  return { ...found, data: useMemo(() => found.data?.filter((grant) => grant[field] === id), [found.data, field, id]) }
}

export function useCreateGrant() {
  return grants.useChange({
    to: ({ botId, connectionId }: { botId: string; connectionId: string }) => ({ id: `${botId}:${connectionId}`, patch: { id: `${botId}:${connectionId}`, agentId: botId, connectionId } }),
    send: ({ botId, connectionId }) => openhut.connections.grant({ bot: botId, connection: connectionId }),
    after: () => void connections.again(),
  })
}

export function useDeleteGrant() {
  return grants.useChange({
    to: ({ id }: Grant) => ({ id, patch: null }),
    send: (grant) => request({ schema: DELETED_GRANT, of: grant.agentId, path: `/api/connection-access/${encodeURIComponent(grant.id)}`, method: 'DELETE' }).then(() => null),
    after: () => void connections.again(),
  })
}

export function useConnectionTools(connection: Connection) {
  return useQuery({
    queryKey: connectionToolsKey(connection.id),
    queryFn: () => request({ schema: TOOL_LIST, path: `/api/tools?${new URLSearchParams({ connectionId: connection.id })}` }).then((page) => page.data),
    retry: false,
  })
}

export function useBotTools(filter: { agentId: string; connectionId: string }) {
  return useQuery({ queryKey: botConnectionToolsKey(filter), queryFn: () => request({ schema: BOT_TOOL_LIST, of: filter.agentId, path: `/api/tool-rules?${new URLSearchParams(filter)}` }).then((page) => page.data) })
}

export function useSetToolPermission() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateBotTools) => request({ schema: BOT_TOOL_LIST, of: body.agentId, path: '/api/tool-rules', method: 'PATCH', body }).then((page) => page.data),
    onSuccess: (tools, body) => client.setQueryData<BotTool[]>(botConnectionToolsKey(body), tools),
  })
}

export function useBotEvents(botId: string) {
  return useQuery({
    queryKey: botEventsKey(botId),
    queryFn: () => request({ schema: EVENT_LIST, of: botId, path: `/api/tool-calls?${new URLSearchParams({ agentId: botId, limit: EVENTS_PER_PAGE })}` }).then((page) => page.data),
  })
}
