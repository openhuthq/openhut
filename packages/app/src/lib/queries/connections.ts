import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { List } from '@openhut/common/api.ts'
import { BotTool, Connection, ConnectionEvent, ConnectionTool, type UpdateBotTools } from '@openhut/common/connections/connection.ts'
import { request } from '@/lib/api-client'
import { botConnectionToolsKey, botEventsKey, CONNECTIONS_KEY, connectionToolsKey } from '@/lib/query-keys'

const CONNECTION_LIST = List(Connection)
const EVENT_LIST = List(ConnectionEvent)
const TOOL_LIST = List(ConnectionTool)
const BOT_TOOL_LIST = List(BotTool)
const EVENTS_PER_PAGE = '25'

export function useConnections() {
  return useQuery({ queryKey: CONNECTIONS_KEY, queryFn: () => request({ schema: CONNECTION_LIST, path: '/api/connections' }).then((page) => page.data) })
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
