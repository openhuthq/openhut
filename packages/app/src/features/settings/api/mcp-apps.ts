import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted } from '@openhut/common/api.ts'
import { McpApp, McpApps, McpFeedback, type McpScope } from '@openhut/common/team/mcp.ts'
import { request } from '@/lib/api-client'
import { MCP_APPS_KEY } from '@/lib/query-keys'

const REMOVED = Deleted('mcp_app')

export function useMcpApps() {
  return useQuery({ queryKey: MCP_APPS_KEY, queryFn: () => request({ schema: McpApps, path: '/api/mcp-apps' }), refetchOnMount: 'always', refetchOnWindowFocus: 'always' })
}

export function useSaveMcpApp() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, scopes }: { id: string; scopes: McpScope[] }) => request({ schema: McpApp, path: `/api/mcp-apps/${encodeURIComponent(id)}`, method: 'PATCH', body: { scopes } }),
    onSuccess: (saved) => client.setQueryData<McpApps>(MCP_APPS_KEY, (apps) => apps && { ...apps, data: apps.data.map((each) => each.id === saved.id ? saved : each) }),
  })
}

export function useRemoveMcpApp() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: REMOVED, path: `/api/mcp-apps/${encodeURIComponent(id)}`, method: 'DELETE' }),
    onSuccess: ({ id }) => client.setQueryData<McpApps>(MCP_APPS_KEY, (apps) => apps && { ...apps, data: apps.data.filter((each) => each.id !== id) }),
  })
}

export function useMcpFeedback() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (feedback: boolean) => request({ schema: McpFeedback, path: '/api/mcp-apps', method: 'PATCH', body: { feedback } }),
    onSuccess: (saved) => client.setQueryData<McpApps>(MCP_APPS_KEY, (apps) => apps && { ...apps, ...saved }),
  })
}
