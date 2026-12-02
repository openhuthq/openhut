import { lazyRetry } from '@/components/error-boundary'
import { Suspense } from 'react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Channel, ChannelKind } from '@openhut/common/channels/channel.ts'
import { useChannels } from '@/features/agents/api/channels'

const SlackDialog = lazyRetry(() => import('@/features/agents/channels/slack-dialog').then((module) => module.SlackDialog))
const TelegramDialog = lazyRetry(() => import('@/features/agents/channels/telegram-dialog').then((module) => module.TelegramDialog))
const DiscordDialog = lazyRetry(() => import('@/features/agents/channels/discord-dialog').then((module) => module.DiscordDialog))
const WhatsappDialog = lazyRetry(() => import('@/features/agents/channels/whatsapp-dialog').then((module) => module.WhatsappDialog))

export function ChannelDialog({ agent, kind, onClose }: { agent: Agent; kind: ChannelKind; onClose: () => void }) {
  const channels = useChannels(agent.id)
  if (!channels.data || !agent.canEdit) return null
  const channel = channels.data.find((each) => each.kind === kind)
  return <Suspense fallback={null}><Kind kind={kind} agent={agent} channel={channel} onClose={onClose} /></Suspense>
}

function Kind({ kind, agent, channel, onClose }: { kind: ChannelKind; agent: Agent; channel: Channel | undefined; onClose: () => void }) {
  if (kind === 'slack') return <SlackDialog agent={agent} channel={channel} onClose={onClose} />
  if (kind === 'discord') return <DiscordDialog agent={agent} channel={channel} onClose={onClose} />
  if (kind === 'whatsapp') return <WhatsappDialog agent={agent} channel={channel} onClose={onClose} />
  return <TelegramDialog agent={agent} channel={channel} onClose={onClose} />
}
