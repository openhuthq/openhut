import { useRef, useState } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Channel } from '@openhut/common/channels/channel.ts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ErrorNote } from '@/components/error-note'
import { ChannelPicker } from '@/features/bots/channels/channel-picker'
import { useConversations, useUpdateChannel } from '@/features/bots/api/channels'
import { HINT } from '@/components/kit'
import { Feedback } from '@/components/feedback'
import { cn } from '@/lib/utils'

export function SlackChannels({ bot, channel, inset = false }: { bot: Bot; channel: Channel; inset?: boolean }) {
  const conversations = useConversations(channel)
  const updateChannel = useUpdateChannel()
  const [picked, setPicked] = useState(channel.allowed)
  const latest = useRef(picked)
  const isOpen = useRef(false)
  const slackName = channel.account?.split('@')[1] ?? bot.name
  const disabled = !bot.canEdit || updateChannel.isPending
  const pick = (next: string[]) => {
    latest.current = next
    setPicked(next)
  }
  const save = () => {
    const next = latest.current
    if (next.length === channel.allowed.length && next.every((id) => channel.allowed.includes(id))) return
    updateChannel.mutate({ channel, change: { allowed: next } }, { onError: () => pick(channel.allowed) })
  }
  return <div className={cn('flex min-w-0 flex-col gap-2', inset && 'pr-3 pb-3 pl-[46px]')}>
    <ChannelPicker label="Slack channels" conversations={conversations.data ?? []} loading={conversations.isFetching} value={picked} disabled={disabled}
      onChange={(next) => { pick(next); if (!isOpen.current) save() }}
      onOpenChange={(open) => { isOpen.current = open; if (!open) save() }}
      note={(each) => <>{each.shared && <Badge variant="outline" title="Shared with people outside this workspace">shared</Badge>}<span className="font-mono text-xs text-mute">{each.members}</span></>} />
    <Feedback error={updateChannel.error} message="Couldn’t save Slack channels. Choose the channels again." />
    <p className={HINT}>For private channels and group DMs, type /invite @{slackName} in Slack if the bot isn’t already there.{' '}
      <Button type="button" variant="link" className="text-xs" disabled={conversations.isFetching} onClick={() => void conversations.refetch()}>
        {conversations.isFetching ? 'Loading channels…' : 'Refresh channels'}
      </Button>
    </p>
    <ErrorNote message={conversations.error?.message} />
  </div>
}
