import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import { Channel, Conversation, TelegramInvite, type CreateChannel, type UpdateChannel } from '@openhut/common/channels/channel.ts'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { conversationsKey } from '@/lib/query-keys'
import { notice } from '@/lib/toast'

const CHANNEL_LIST = List(Channel)
const CONVERSATION_LIST = List(Conversation)
const DELETED_CHANNEL = Deleted('channel')

const pathOf = (channelId: string) => `/api/channels/${encodeURIComponent(channelId)}`

const channels = defineStore<Channel>({
  name: 'channels',
  part: (channel) => channel.agentId,
  load: async (botId) => {
    const page = await request({ schema: CHANNEL_LIST, of: botId, path: `/api/channels?${new URLSearchParams({ agentId: botId })}` })
    return Promise.all(page.data.map((channel) => channel.status === 'linking' ? request({ schema: Channel, of: botId, path: pathOf(channel.id) }) : channel))
  },
})

async function putChannel(channel: Channel) {
  for (const old of channels.read(channel.agentId) ?? []) if (old.kind === channel.kind && old.id !== channel.id) await channels.drop(old.id)
  await channels.put(channel)
}

export function useChannels(botId: string) {
  return channels.use(botId, { refetchInterval: (query) => query.state.data?.some((channel) => channel.status === 'linking') ? 3_000 : false })
}

export function useCreateChannel() {
  return useMutation({
    mutationFn: (body: CreateChannel) => request({ schema: Channel, of: body.agentId, path: '/api/channels', method: 'POST', body }),
    onSuccess: putChannel,
  })
}

export function useUpdateChannel() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ channel, change }: { channel: Channel; change: UpdateChannel }) => request({ schema: Channel, of: channel.agentId, path: pathOf(channel.id), method: 'PATCH', body: change }),
    onSuccess: async (channel) => {
      await putChannel(channel)
      void client.invalidateQueries({ queryKey: conversationsKey(channel.id) })
    },
  })
}

export function useSyncProfile() {
  return useMutation({
    mutationFn: (channel: Channel) => request({ schema: Channel, of: channel.agentId, path: `${pathOf(channel.id)}/profile-syncs`, method: 'POST' }),
    onSuccess: putChannel,
  })
}

export function useTelegramInvite() {
  return useMutation({
    mutationFn: (channel: Channel) => request({ schema: TelegramInvite, of: channel.agentId, path: `${pathOf(channel.id)}/telegram-invites`, method: 'POST' }),
  })
}

export function useConversations(channel: Channel | undefined, { waiting = false }: { waiting?: boolean } = {}) {
  return useQuery({
    queryKey: conversationsKey(channel?.id ?? ''),
    queryFn: () => request({ schema: CONVERSATION_LIST, of: channel?.agentId ?? '', path: `${pathOf(channel?.id ?? '')}/conversations` }).then((page) => page.data),
    enabled: !!channel,
    staleTime: waiting ? 0 : 30_000,
    refetchInterval: (query) => waiting && !query.state.data?.length ? 3_000 : false,
  })
}

export function useDeleteChannel() {
  return channels.useChange({
    to: ({ id }: Channel) => ({ id, patch: null }),
    send: (channel) => request({ schema: DELETED_CHANNEL, of: channel.agentId, path: pathOf(channel.id), method: 'DELETE' }).then(() => null),
    onError: () => notice({ title: 'Couldn’t disconnect the channel', note: 'It’s still connected. Try again.', failure: true }),
  })
}
