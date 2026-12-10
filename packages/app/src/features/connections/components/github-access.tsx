import { useContext, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button } from '@/components/ui/button'
import { RequestCard } from '@/components/request-card'
import { Glyph } from '@/components/glyph'
import { Dot, I, PILL, SetupSheet } from '@/components/kit'
import { HoldAnswer } from '@/lib/queries/asks'
import { asksKey } from '@/lib/query-keys'
import { Avatar, useGithubSetup } from '@/features/connections/components/github-app'
import { useAskForGithub, useGithubApp, useWaiting } from '@/features/connections/api/github-app'
import { copyText } from '@/lib/clipboard'
import { open, useOpen } from '@/lib/router'
import { useIsAdmin } from '@/lib/queries/people'
import { toast } from '@/lib/toast'
import { askLine } from '@/lib/asks'
import { cn } from '@/lib/utils'

export function GitHubAskRow({ agent, ask, compact, connect }: { agent: Agent; ask: Ask; compact: boolean; connect: ReactNode }) {
  const info = useGithubApp().data
  const askAdmin = useAskForGithub()
  const admin = useIsAdmin()
  const opened = useOpen() === `connect:${ask.id}`
  const live = ask.status === 'open'
  const may = agent.canEdit || ask.anyone
  const inbox = useContext(HoldAnswer)
  const waiting = useWaiting(ask.id, live && !!info?.app) > 0
  const client = useQueryClient()
  const [was, setWas] = useState(false)
  if (was !== waiting) {
    setWas(waiting)
    if (was) void client.invalidateQueries({ queryKey: asksKey(agent.id) })
  }
  const app = info?.app
  const note = !info || !live ? undefined : !app ? (info.asked ? 'Waiting for an admin to set up GitHub' : 'GitHub isn’t set up yet.') : waiting ? `Waiting for the owner to approve ${app.slug}` : undefined
  const dot = live && ((info && !app && info.asked) || waiting)
  const dialog = opened && live && info && (app ? connect : admin && <GitHubSetupDialog onClose={() => open()} />)
  const action = live && info && <RowAction agent={agent} may={may} askId={ask.id} admin={admin} app={!!app} asked={info.asked} waiting={waiting} installUrl={app?.installUrl} onAsk={() => askAdmin.mutate(undefined)} />
  if (inbox) return <>
    <RequestCard agent={agent} change={ask} title={ask.title} description={note ?? ask.description} actions={action} />
    {dialog}
  </>
  return <>
    <div className={cn('flex min-w-0 items-center', compact ? 'h-7 gap-2' : 'min-h-11 gap-3 rounded-lg px-2')} data-ask={ask.id}>
      <span className={cn('grid shrink-0 place-items-center', compact ? 'size-4' : 'size-6')}><Glyph name="github" size={compact ? 16 : 20} /></span>
      <span className={cn('flex min-w-0 flex-1 flex-col', compact ? 'text-[13px]' : 'text-sm')}>
        <span className="flex min-w-0 items-center gap-1 whitespace-nowrap"><span className="shrink-0 text-ink">GitHub</span>{app && !note && <><span className="text-mute">·</span><Avatar url={app.ownerAvatar} name={app.owner} org={app.ownerType === 'Organization'} size={20} /><span className="truncate text-ink">{app.owner}</span></>}{compact && <><span className="text-mute">·</span><span className="truncate text-mute">{askLine(ask)}</span></>}</span>
        {!note && !compact && <span className="truncate text-[13px] text-mute">{askLine(ask)}</span>}
        {note && !compact && <span className="flex items-center gap-1.5 text-xs text-mute">{dot && <Dot tone="wait" />}{note}</span>}
      </span>
      {ask.status === 'done' && <span className={cn('inline-flex items-center gap-1.5 text-ink', compact ? 'text-[13px]' : 'h-7 text-[13px]')}><I icon={CheckmarkCircle02Icon} size={compact ? 14 : 16} className="text-hue-green" />{!compact && 'Connected'}</span>}
      {ask.status === 'declined' && <span className="text-[13px] text-mute">Not now</span>}
      {ask.status === 'expired' && <span className="text-[13px] text-mute">Expired</span>}
      {action}
    </div>
    {dialog}
  </>
}

function RowAction({ agent, may, askId, admin, app, asked, waiting, installUrl, onAsk }: { agent: Agent; may: boolean; askId: string; admin: boolean; app: boolean; asked: boolean; waiting: boolean; installUrl?: string; onAsk: () => void }) {
  const quiet = useContext(HoldAnswer) ? { variant: 'default', size: 'sm' } as const : { variant: 'ghost', className: PILL } as const
  const main = useContext(HoldAnswer) ? quiet : { variant: 'secondary', className: PILL } as const
  if (!app && admin) return <Button type="button" {...main} onClick={() => open(`connect:${askId}`)}>Connect GitHub</Button>
  if (!app) return asked ? <Button type="button" variant="ghost" className={cn(PILL, 'text-mute')} disabled>Asked</Button> : <Button type="button" {...quiet} onClick={onAsk}>Ask an admin</Button>
  if (!may) return <span className="text-[13px] text-mute">Waiting for {agent.name}’s owner</span>
  if (waiting && installUrl) return <Button type="button" {...quiet} onClick={() => void copyText(installUrl).then(() => toast('Link copied', 'Send it to the owner of the account on GitHub.'))}>Copy link</Button>
  return <Button type="button" {...main} onClick={() => open(`connect:${askId}`)}>Connect GitHub</Button>
}

function GitHubSetupDialog({ onClose }: { onClose: () => void }) {
  const setup = useGithubSetup({ onClose })
  return <SetupSheet modal brand="github" onClose={onClose} {...setup.sheet} />
}
