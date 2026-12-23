import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Computer, ConnectCommand } from '@openhut/common/computers.ts'
import { bots } from '@/db/bots'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { useCloudUrl } from '@/db/setup'

const pathOf = (id: string): string => `/api/computers/${encodeURIComponent(id)}`

export const computers = defineStore<Computer>({
  name: 'computers',
  load: async () => (await request({ schema: z.object({ data: z.array(Computer) }), path: '/api/computers' })).data,
})

export function sizeOf({ cpus, memoryGb }: Computer): string[] {
  return [...cpus ? [`${cpus} vCPU`] : [], ...memoryGb ? [`${memoryGb} GB`] : []]
}

export function useComputers({ watch }: { watch?: boolean } = {}) {
  return computers.use('all', { refetchInterval: watch ? 2000 : false })
}

export const useHomeComputer = (): string => useCloudUrl() ? 'OpenHut Cloud' : 'This server'

export function useConnectCommand() {
  return useQuery({ queryKey: ['connect-command'], queryFn: () => request({ schema: ConnectCommand, path: '/api/computers/links', method: 'POST' }), gcTime: 0, staleTime: Infinity })
}

export const useRenameComputer = () => computers.useChange({
  to: ({ id, name }: { id: string; name: string }) => ({ id, patch: { name } }),
  send: ({ id, name }) => request({ schema: Computer, path: pathOf(id), method: 'PATCH', body: { name } }),
})

export function useRemoveComputer() {
  return useMutation({
    mutationFn: (id: string) => request({ schema: z.object({ id: z.string() }), path: pathOf(id), method: 'DELETE' }),
    onSuccess: ({ id }) => { computers.drop(id); bots.again() },
  })
}

export function useMoveBots() {
  return useMutation({
    mutationFn: async (moves: { agentId: string; computerId: string | null }[]) => {
      const failed: string[] = []
      for (const { agentId: botId, computerId } of moves) {
        await request({ schema: z.object({ id: z.string() }), path: `/api/bots/${encodeURIComponent(botId)}`, method: 'PATCH', body: { computerId } }).catch((err: unknown) => failed.push(err instanceof Error ? err.message : String(err)))
      }
      if (failed.length) throw new Error([...new Set(failed)].join(' '))
    },
    onSettled: () => bots.again(),
  })
}
