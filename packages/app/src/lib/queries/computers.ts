import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Computer } from '@openhut/common/computers.ts'
import { request } from '@/lib/api-client'
import { useCloudUrl } from '@/lib/queries/setup'
import { AGENTS_KEY, COMPUTERS_KEY } from '@/lib/query-keys'

const path = (id: string): string => `/api/computers/${encodeURIComponent(id)}`

export function sizeOf({ cpus, memoryGb }: Computer): string[] {
  return [...cpus ? [`${cpus} vCPU`] : [], ...memoryGb ? [`${memoryGb} GB`] : []]
}

export function useComputers() {
  const cloud = !!useCloudUrl()
  return useQuery({ queryKey: COMPUTERS_KEY, queryFn: async () => (await request({ schema: z.object({ data: z.array(Computer) }), path: '/api/computers' })).data, enabled: cloud })
}

export function useSshKey() {
  return useQuery({ queryKey: ['ssh-key'], queryFn: () => request({ schema: z.object({ key: z.string() }), path: '/api/computers/ssh-key' }) })
}

function useSaved<T>(mutationFn: (value: T) => Promise<Computer>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (saved) => client.setQueryData<Computer[]>(COMPUTERS_KEY, (list = []) => list.some(({ id }) => id === saved.id) ? list.map((each) => each.id === saved.id ? saved : each) : [...list, saved]),
    onError: () => client.invalidateQueries({ queryKey: COMPUTERS_KEY }),
  })
}

export const useConnectComputer = () => useSaved((address: string) => request({ schema: Computer, path: '/api/computers', method: 'POST', body: { address } }))
export const useRenameComputer = () => useSaved(({ id, name }: { id: string; name: string }) => request({ schema: Computer, path: path(id), method: 'PATCH', body: { name } }))
export const useCheckComputer = () => useSaved((id: string) => request({ schema: Computer, path: `${path(id)}/checks`, method: 'POST' }))

export function useRemoveComputer() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: z.object({ id: z.string() }), path: path(id), method: 'DELETE' }),
    onSuccess: ({ id }) => client.setQueryData<Computer[]>(COMPUTERS_KEY, (list) => list?.filter((each) => each.id !== id)),
  })
}

export function useMoveAgents() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (moves: { agentId: string; computerId: string | null }[]) => {
      const failed: string[] = []
      for (const { agentId, computerId } of moves) {
        await request({ schema: z.object({ id: z.string() }), path: `/api/agents/${encodeURIComponent(agentId)}`, method: 'PATCH', body: { computerId } }).catch((err: unknown) => failed.push(err instanceof Error ? err.message : String(err)))
      }
      if (failed.length) throw new Error([...new Set(failed)].join(' '))
    },
    onSettled: () => client.invalidateQueries({ queryKey: AGENTS_KEY }),
  })
}
