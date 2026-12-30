import { useState } from 'react'
import { LinkSquare02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Channel } from '@openhut/common/channels/channel.ts'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { LoadError } from '@/components/error-note'
import { Busy, Status } from '@/components/status'
import { I } from '@/components/ui/icon'
import { SetupSheet, Step } from '@/components/window'
import { ChannelPicker } from '@/features/bots/channels/channel-picker'
import { useConversations, useCreateChannel, useSyncProfile, useUpdateChannel } from '@/features/bots/api/channels'
import { fieldError, formError } from '@/lib/api-client'
import { formValues, pasteToken } from '@/lib/form'
import { Hint } from '@/components/rows'

const TOKEN = String.raw`[\w\-]{20,}\.[\w\-]{4,}\.[\w\-]{20,}`

export function DiscordDialog({ bot, channel, onClose }: { bot: Bot; channel: Channel | undefined; onClose: () => void }) {
  const createChannel = useCreateChannel()
  const updateChannel = useUpdateChannel()
  const syncProfile = useSyncProfile()
  const conversations = useConversations(channel, { waiting: !!channel && !channel.allowed.length })
  const [picked, setPicked] = useState<string[] | undefined>(undefined)
  const chosen = picked ?? channel?.allowed ?? []
  const live = !!channel && channel.allowed.length > 0
  const joined = (conversations.data?.length ?? 0) > 0
  const servers = [...new Set((conversations.data ?? []).map((each) => each.group ?? ''))]
  const changed = !!channel && (chosen.length !== channel.allowed.length || chosen.some((id) => !channel.allowed.includes(id)))
  const save = () => channel && updateChannel.mutate({ channel, change: { allowed: chosen } }, { onSuccess: () => setPicked(undefined) })
  const foot = !channel
    ? createChannel.isPending ? <Busy label="Checking with Discord…" /> : <><Button data-cancel variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="discord-main">Next</Button></>
    : updateChannel.isPending ? <Busy label="Connecting…" />
    : changed ? <><Button data-cancel variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!chosen.length} onClick={save}>{live ? 'Save' : 'Connect'}</Button></>
    : <Button variant={live ? 'default' : 'secondary'} onClick={onClose}>{live ? 'Done' : 'Close'}</Button>
  return <SetupSheet brand="discord" title={live ? `${bot.name} on Discord` : `Connect ${bot.name} to Discord`} blurb={live ? `${channel.account ?? 'Its bot'} answers in ${channel.allowed.length === 1 ? 'one channel' : `${channel.allowed.length} channels`} when someone mentions it.` : `${bot.name} gets its own Discord bot.`}
    eta={channel ? undefined : '2 minutes'} safe="Only people in its channels can talk to it." error={formError(createChannel.error ?? updateChannel.error ?? syncProfile.error, ['botToken', 'allowed'])} foot={foot} onClose={onClose}>
    {live && channel.outOfSync && <div role="status" className="flex items-start gap-3 rounded-lg border border-hair px-3 py-2.5">
      <div className="grid min-w-0 flex-1 gap-1"><Status tone="bad">Name out of sync</Status><Hint>{channel.outOfSync}</Hint></div>
      {syncProfile.isPending ? <Busy label="Retrying…" /> : <Button variant="secondary" size="sm" disabled={!bot.canEdit} onClick={() => syncProfile.mutate(channel)}>Retry</Button>}
    </div>}
    <form id="discord-main" className="contents" onSubmit={(event) => {
      const field = formValues(event)
      createChannel.mutate({ kind: 'discord', agentId: bot.id, botToken: field('botToken'), allowed: [] })
    }}>
      <Step n={1} title="Make the bot" state={channel ? 'done' : 'now'} tag={channel?.account ?? undefined}>
        {!channel && <>
          <div><Button variant="secondary" size="sm" href="https://discord.com/developers/applications" target="_blank" rel="noreferrer"><I icon={LinkSquare02Icon} size={12} />Open Discord</Button></div>
          <Hint>In Discord: <b>New Application</b>, call it {bot.name}. On <b>Installation</b>, set <b>Install Link</b> to <b>None</b>. On <b>Bot</b>, turn <b>Public Bot</b> off and <b>Message Content Intent</b> on, then <b>Reset Token</b>.</Hint>
          <Field label={<span className="text-xs font-medium text-mute">Then paste the token here</span>} error={fieldError(createChannel.error, 'botToken')}>{(control) =>
            <Input {...control} mono name="botToken" required pattern={TOKEN} onPaste={pasteToken({ pattern: TOKEN })} title="Paste the bot token from the Bot page." placeholder="Paste the token" autoComplete="off" />}</Field>
        </>}
      </Step>
      <Step n={2} title="Add it to your server" state={joined ? 'done' : channel ? 'now' : 'next'} tag={joined ? servers.filter(Boolean).join(', ') : undefined}>
        {channel && !joined && <>
          {channel.link && <div><Button variant="secondary" size="sm" href={channel.link} target="_blank" rel="noreferrer"><I icon={LinkSquare02Icon} size={12} />Add {bot.name} to a server</Button></div>}
          <Hint>Discord opens with the right permissions already ticked. Pick the server, then <b>Authorize</b>.</Hint>
          <span className="inline-flex items-center gap-2 text-xs text-mute"><Spinner className="size-3" />Waiting for {bot.name} to join…</span>
          <LoadError of={conversations} />
        </>}
        {live && channel.link && <a className="w-fit text-xs text-mute" href={channel.link} target="_blank" rel="noreferrer">Add it to another server</a>}
      </Step>
    </form>
    <Step n={3} title="Pick its channels" state={joined ? 'now' : 'next'}>
      {joined && <ChannelPicker label="Discord channels" conversations={conversations.data ?? []} loading={conversations.isPending} value={chosen} onChange={setPicked}
        onOpenChange={(open) => { if (open) void conversations.refetch() }}
        note={(each) => servers.length > 1 && <span className="text-xs text-mute">{each.group}</span>}
        blocked={(each) => each.joined ? undefined : 'No access'} />}
      {live && !chosen.length && <Hint>Keep at least one channel. To stop {bot.name} answering, turn Discord off in Channels.</Hint>}
      {joined && <Hint>Private channels need {channel?.account ?? 'its bot'} added in Discord first.</Hint>}
    </Step>
  </SetupSheet>
}
