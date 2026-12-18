import { useEffect, useState, type ClipboardEvent } from 'react'
import { LinkSquare02Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Channel } from '@openhut/common/channels/channel.ts'
import { slackCreateUrl, slackManifest } from './slack-manifest'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CopyButton } from '@/components/copy-button'
import { Busy, HINT, I, PILL, SetupSheet, Step } from '@/components/kit'
import { useConversations, useCreateChannel } from '@/features/agents/api/channels'
import { slackIcon } from '@/components/agent-face'
import { SlackChannels } from '@/features/agents/channels/slack-channels'
import { formError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { BASE } from '@/lib/base'
import { useSetup } from '@/lib/queries/setup'

const TOKENS = [
  { key: 'signingSecret', match: /^[a-f0-9]{32}$/, shown: (value: string) => `…${value.slice(-4)}`, label: 'Signing secret', where: 'Basic Information › App Credentials' },
  { key: 'botToken', match: /^xoxb-/, shown: (value: string) => `xoxb-…${value.slice(-4)}`, label: 'Bot token', where: 'Install App › Bot User OAuth Token' },
] as const
type Tokens = Partial<Record<(typeof TOKENS)[number]['key'], string>>

export function SlackDialog({ agent, channel, onClose }: { agent: Agent; channel: Channel | undefined; onClose: () => void }) {
  const base = useSetup().data?.stableBase || BASE
  const createChannel = useCreateChannel()
  const [opened, setOpened] = useState(false)
  const [tokens, setTokens] = useState<Tokens>({})
  const [wrong, setWrong] = useState(false)
  const live = !!channel && channel.allowed.length > 0
  useEffect(() => {
    if (channel || !createChannel.isIdle || !tokens.signingSecret || !tokens.botToken) return
    createChannel.mutate({ kind: 'slack', agentId: agent.id, signingSecret: tokens.signingSecret, botToken: tokens.botToken })
  }, [agent.id, channel, createChannel, tokens])
  const take = (raw: string) => {
    const token = raw.trim()
    const kind = TOKENS.find((each) => each.match.test(token))
    setWrong(!kind && token.length > 0)
    if (!kind) return
    createChannel.reset()
    setTokens((now) => ({ ...now, [kind.key]: token }))
  }
  const foot = live || channel
    ? <Button type="button" variant={live ? 'default' : 'secondary'} onClick={onClose}>{live ? 'Done' : 'Close'}</Button>
    : createChannel.isPending ? <Busy label="Checking with Slack…" /> : <Button type="button" data-cancel variant="secondary" onClick={onClose}>Cancel</Button>
  return <SetupSheet brand="slack" title={channel ? `${agent.name} on Slack` : `Connect ${agent.name} to Slack`} blurb={live ? `${channel.account ?? 'Its app'} is live.` : `${agent.name} gets its own Slack app.`} eta={channel ? undefined : '3 minutes'}
    safe="Only people in its channels can talk to it." error={formError(createChannel.error, [])} foot={foot} onClose={onClose}>
    <Step n={1} title="Create the Slack app" state={channel || opened ? 'done' : 'now'}>
      {!channel && !opened && <>
        <div className="flex flex-wrap gap-1.5">
          <a className={cn(buttonVariants({ variant: 'secondary' }), PILL)} href={slackCreateUrl({ ...agent, base })} target="_blank" rel="noreferrer" onClick={() => setOpened(true)}><I icon={LinkSquare02Icon} size={12} />Create the Slack app</a>
          <CopyButton text={JSON.stringify(slackManifest({ ...agent, base }), null, 2)} label="Copy manifest" className={PILL} />
        </div>
        <p className={HINT}>Slack opens with {agent.name}’s name and settings filled in. Pick your workspace, then <b>Create</b>.</p>
        <Button type="button" variant="link" className="w-fit text-xs font-normal text-mute" onClick={() => setOpened(true)}>I already made it</Button>
      </>}
    </Step>
    <Step n={2} title="Paste the token and secret" state={channel ? 'done' : opened ? 'now' : 'next'} tag={channel?.account ?? undefined}>
      {!channel && opened && <>
        <label className="flex flex-col gap-1.5"><span className="text-xs font-medium text-mute">Paste each one here. OpenHut works out which is which.</span>
          <Input mono value="" placeholder="Paste a token or secret" autoComplete="off" aria-invalid={wrong || undefined} disabled={createChannel.isPending}
            onChange={(event) => take(event.target.value)} onPaste={(event: ClipboardEvent<HTMLInputElement>) => { event.preventDefault(); take(event.clipboardData.getData('text')) }} /></label>
        {wrong && <p className="m-0 text-xs text-fail">That isn’t a Slack bot token or signing secret. Bot tokens start with xoxb-. The signing secret is 32 letters and numbers.</p>}
        <div className="flex flex-col gap-1.5">{TOKENS.map((each) => <div key={each.key} className="flex items-center gap-2 text-[13px]">
          {tokens[each.key] ? <I icon={Tick02Icon} size={14} className="text-pass" /> : <span className="size-3.5 rounded-[4px] border-[1.5px] border-mute-2" />}
          <span className="shrink-0 whitespace-nowrap">{each.label}</span>
          <span className="ml-auto truncate pl-3 font-mono text-xs text-mute">{tokens[each.key] ? each.shown(tokens[each.key] ?? '') : each.where}</span>
        </div>)}</div>
      </>}
    </Step>
    <Step n={3} title="Pick its channels" state={live ? 'done' : channel ? 'now' : 'next'} tag={live ? `${channel.allowed.length} picked` : undefined}>
      {channel && <><SlackChannels key={channel.allowed.join()} agent={agent} channel={channel} /><SharedNote agent={agent} channel={channel} /></>}
    </Step>
    {channel && <FaceNote agent={agent} />}
  </SetupSheet>
}

function SharedNote({ agent, channel }: { agent: Agent; channel: Channel }) {
  const shared = (useConversations(channel).data ?? []).filter((each) => each.shared && channel.allowed.includes(each.id))
  if (!shared.length) return null
  return <p className="m-0 rounded-lg bg-warning-subtle px-3 py-2 text-xs text-warning-foreground">{shared.map((each) => `#${each.name}`).join(', ')} {shared.length === 1 ? 'includes' : 'include'} people outside your workspace. They could ask {agent.name} to use everything it has access to.</p>
}

function FaceNote({ agent }: { agent: Agent }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => { void slackIcon(agent).then((png) => setSrc(`data:image/png;base64,${png}`)) }, [agent])
  return <div className="flex items-center gap-3 rounded-lg bg-soft px-3 py-2.5 text-xs text-body">
    {src && <img src={src} alt={`${agent.name}’s picture`} width={36} height={36} draggable className="shrink-0 cursor-grab rounded-lg" />}
    <span>To use this picture in Slack, drag it onto <b className="font-medium text-ink">Basic Information › App icon</b>.{' '}
      {src && <a href={src} download={`${agent.name}.png`} className={cn(buttonVariants({ variant: 'link' }), 'text-xs')}>Download picture</a>}
    </span>
  </div>
}
