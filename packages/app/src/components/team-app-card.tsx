import type { Ref } from 'react'
import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import { appState } from '@openhut/common/team-app.ts'
import { Face } from '@/components/bot-face'
import { Button, type ButtonVariants } from '@/components/ui/button'
import { CardFoot, CardHead, ChatCard, type CardTone } from '@/components/chat-card'
import { CopyButton } from '@/components/copy-button'
import { I } from '@/components/ui/icon'
import { PersonFace } from '@/components/person-face'
import { artifactPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useIsAdmin } from '@/db/people'
import { client } from '@/db/client'
import { knownApp, useTeamApps, type TeamApp } from '@/db/team-apps'
import { personName } from '@/lib/format'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, usePath } from '@/lib/router'
import { withBase } from '@/lib/base'
import { notice } from '@/lib/toast'
import { cn } from '@/lib/utils'

export function useAppBy(app?: TeamApp, size = 18) {
  const bots = useBots().data
  const bot = bots?.find((each) => each.id === app?.bot)
  if (bot) return { bot, name: bot.name, face: <Face bot={bot} size={size} state="idle" still /> }
  if (!app?.owner || (app.bot && !bots)) return undefined
  const name = app.owner.name || personName(app.owner.email)
  return { name, face: <PersonFace name={name} email={app.owner.email} size={size} /> }
}

export function useAppCard(app: TeamApp) {
  const by = useAppBy(app)
  const { url, update, status } = appState(app, useTeamApps().data?.base)
  const draft = by?.bot && app.artifact ? artifactPath({ botId: app.bot, threadId: app.bot, artifactId: app.artifact }) : `/apps/${app.id}`
  return { by, url, update, status, draft }
}

export function TeamAppCard({ app, ref }: { app: TeamApp; ref?: Ref<HTMLDivElement> }) {
  const { by, url, update, status, draft } = useAppCard(app)
  const current = !!url && !update
  return <ChatCard ref={ref}>
    <CardHead icon={<AppIcon app={app} className="size-8 rounded-lg text-sm" />} tone={toneOf(app, url)} title={app.title}
      status={update ? `${status} · People see version ${app.live}` : [status, by?.name].filter(Boolean).join(' · ')} aside={update && <LiveLink url={url} />} />
    <CardFoot>
      {current && <><OpenLive url={url} /><CopyButton text={url} label="Copy link" /></>}
      <ManageApp app={app} variant={current ? 'quiet' : 'default'} />
      {!current && <LinkForAdmin app={app} />}
      {!current && <Button size="sm" variant="secondary" href={draft}>Open draft</Button>}
    </CardFoot>
  </ChatCard>
}

export function toneOf(app: TeamApp, url?: string): CardTone {
  if (app.deployment === 'failed') return 'failed'
  if (app.deployment === 'domain' || app.live !== app.version) return 'needs'
  return url ? 'done' : 'info'
}

export function OpenLive({ url }: { url: string }) {
  return <Button size="sm" href={url} target="_blank" rel="noopener noreferrer">Open app<I icon={ArrowUpRight01Icon} size={14} /></Button>
}

export function LiveLink({ url }: { url?: string }) {
  return url && <Button size="sm" variant="quiet" href={url} target="_blank" rel="noopener noreferrer">Live app<I icon={ArrowUpRight01Icon} size={14} /></Button>
}

export const manageApp = (path: string, id: string) => `${path}?open=team-apps&id=${encodeURIComponent(id)}`

export function LinkForAdmin({ app }: { app: TeamApp }) {
  return !useIsAdmin() && <CopyButton text={location.origin + withBase(manageApp('/apps', app.id))} label="Copy link for an admin" />
}

export async function tellPublished({ id, chat }: { id: string; chat: string }) {
  await client.refetchQueries({ queryKey: ['team-apps'] })
  const app = knownApp(id)
  if (!app) return
  const { url } = appState(app, client.getQueryData<{ base: string | null }>(['team-apps'])?.base)
  if (url && app.live === app.version) return notice({ title: `${app.title} is live`, note: `Version ${app.version} is out. Share it from the bot’s chat or Apps.`, action: { label: 'Open app', onClick: () => window.open(url, '_blank', 'noopener') } })
  if (app.deployment === 'domain') notice({ title: `${app.title} is publishing`, note: 'Cloudflare is setting up its address. The bot’s chat shows when it’s live.', action: { label: 'Open chat', onClick: () => navigate(chat) } })
}

export const connectCloudflare = () => navigate('/apps?open=team-apps&setup=1', true)

export function ManageApp({ app, variant }: { app: TeamApp; variant: ButtonVariants['variant'] }) {
  const admin = useIsAdmin()
  const { url, update } = appState(app, useTeamApps().data?.base)
  const path = usePath()
  if (!admin) return url && !update ? null : <span className="px-1.5 text-caption text-mute">An admin publishes it</span>
  return <Button size="sm" variant={variant} onClick={() => navigate(manageApp(path, app.id), true)}>
    <span>{app.deployment === 'domain' ? 'Publishing…' : app.deployment === 'failed' ? 'Try again' : url && !update ? 'Share' : 'Publish…'}</span>
  </Button>
}

export function AppIcon({ app, className }: { app: TeamApp; className: string }) {
  if (app.icon) return <img src={app.icon} alt="" draggable={false} className={cn('block shrink-0 bg-white', className)} />
  return <span aria-hidden className={cn('grid shrink-0 place-items-center bg-mid font-semibold text-ink', className)}>{Array.from(app.title)[0]?.toUpperCase()}</span>
}

export function AppTitle({ app, as: Name = 'span' }: { app: TeamApp; as?: 'h1' | 'span' }) {
  const phone = useMedia(PHONE)
  return <>
    <AppIcon app={app} className="size-6 rounded-md text-xs" />
    <span className={cn('min-w-0 items-baseline gap-x-2', phone ? 'flex' : '@container grid flex-1 grid-cols-[minmax(0,auto)_minmax(3.25rem,1fr)]')}>
      <Name title={app.title} className={cn('m-0 max-w-full [font:inherit]', phone ? 'line-clamp-2 text-left' : 'truncate')}>{app.title}</Name>
      {!phone && <span aria-hidden={Name === 'span'} className="contents"><AppNote app={app} /></span>}
    </span>
  </>
}

export function AppNote({ app }: { app: TeamApp }) {
  const { url } = appState(app, useTeamApps().data?.base)
  return <span className="inline-flex max-w-full min-w-0 text-caption font-normal text-mute"><span className="shrink-0">{url ? 'Preview' : 'Draft'}</span><span className="truncate whitespace-pre @max-[270px]:hidden"> · Changes here won’t be saved</span></span>
}
