import { lazyRetry } from '@/components/error-boundary'
import { Suspense } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Channel, ChannelKind } from '@openhut/common/channels/channel.ts'
import { useChannels } from '@/features/bots/api/channels'

const SlackDialog = lazyRetry(() => import('@/features/bots/channels/slack-dialog').then((module) => module.SlackDialog))
const TelegramDialog = lazyRetry(() => import('@/features/bots/channels/telegram-dialog').then((module) => module.TelegramDialog))
const DiscordDialog = lazyRetry(() => import('@/features/bots/channels/discord-dialog').then((module) => module.DiscordDialog))

export function ChannelDialog({ bot, kind, onClose }: { bot: Bot; kind: ChannelKind; onClose: () => void }) {
  const channels = useChannels(bot.id)
  if (!channels.data || !bot.canEdit) return null
  const channel = channels.data.find((each) => each.kind === kind)
  return <Suspense fallback={null}><Kind kind={kind} bot={bot} channel={channel} onClose={onClose} /></Suspense>
}

function Kind({ kind, bot, channel, onClose }: { kind: ChannelKind; bot: Bot; channel: Channel | undefined; onClose: () => void }) {
  if (kind === 'slack') return <SlackDialog bot={bot} channel={channel} onClose={onClose} />
  if (kind === 'discord') return <DiscordDialog bot={bot} channel={channel} onClose={onClose} />
  return <TelegramDialog bot={bot} channel={channel} onClose={onClose} />
}
