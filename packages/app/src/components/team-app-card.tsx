import { appState } from '@openhut/common/team-app.ts'
import { Face } from '@/components/bot-face'
import { Button, type ButtonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/copy-button'
import { artifactPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useIsAdmin } from '@/db/people'
import { useTeamApps, type TeamApp } from '@/db/team-apps'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, usePath } from '@/lib/router'
import { cn } from '@/lib/utils'

export function TeamAppCard({ app }: { app: TeamApp }) {
  const bot = useBots().data?.find(b => b.id === app.bot)
  const { url, status } = appState(app, useTeamApps().data?.base)
  const path = usePath()
  const href = url ?? (app.artifact ? artifactPath({ botId: app.bot, threadId: app.bot, artifactId: app.artifact }) : manageApp(path, app.id))
  const target = url ? '_blank' : undefined
  return <div className="grid w-full min-w-0 max-w-[460px] gap-3 rounded-lg border border-hair bg-card p-3 text-left text-ink">
    <a href={href} target={target} rel="noopener noreferrer" className="flex min-w-0 items-center gap-2.5 text-ink no-underline">
      <AppIcon app={app} className="size-10 rounded-lg text-base" />
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate text-sm font-medium">{app.title}</span>
        <span className="flex min-w-0 items-center gap-1 text-caption text-mute">{bot && <Face bot={bot} size={18} state="idle" still />}<span className="truncate">{status}{bot && ' · ' + bot.name}</span></span>
      </span>
    </a>
    {url && <span className="text-caption text-mute">Sign in with your invited email.</span>}
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm" variant="secondary" href={href} target={target} rel="noopener noreferrer">Open app</Button>
      {url && <CopyButton text={url} label="Copy link" />}
      <ManageApp app={app} variant={url ? 'ghost' : 'secondary'} />
    </div>
  </div>
}

export const manageApp = (path: string, id: string) => `${path}?open=team-apps&id=${encodeURIComponent(id)}`

export const connectCloudflare = () => navigate('/apps?open=team-apps&setup=1', true)

export function ManageApp({ app, variant }: { app: TeamApp; variant: ButtonVariants['variant'] }) {
  const admin = useIsAdmin()
  const { url, update } = appState(app, useTeamApps().data?.base)
  const path = usePath()
  if (!admin) return null
  return <Button size="sm" variant={variant} onClick={() => navigate(manageApp(path, app.id), true)}>
    <span>{update ? <>Review<span className="@max-[480px]:hidden"> update</span></> : url ? 'Access' : 'Publish'}</span>
  </Button>
}

export function AppIcon({ app, className }: { app: TeamApp; className: string }) {
  if (app.icon) return <img src={app.icon} alt="" draggable={false} className={cn('block shrink-0', className)} />
  return <span aria-hidden className={cn('grid shrink-0 place-items-center bg-soft font-medium text-mute', className)}>{Array.from(app.title)[0]?.toUpperCase()}</span>
}

export function AppTitle({ app, as: Name = 'span' }: { app: TeamApp; as?: 'h1' | 'span' }) {
  const phone = useMedia(PHONE)
  return <>
    <AppIcon app={app} className="size-6 rounded-md text-xs" />
    <span className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2', !phone && '@container flex-1')}>
      <Name title={app.title} className={cn('m-0 max-w-full [font:inherit]', phone ? 'line-clamp-2 text-left' : 'truncate')}>{app.title}</Name>
      {!phone && <span aria-hidden={Name === 'span'} className="contents"><AppNote app={app} /></span>}
    </span>
  </>
}

export function AppNote({ app }: { app: TeamApp }) {
  const { url } = appState(app, useTeamApps().data?.base)
  return <span className="max-w-full truncate text-caption font-normal text-mute"><span className="@max-[270px]:hidden">{url ? 'Preview' : 'Draft'} · </span>Changes <span className="@max-[270px]:hidden">here </span>won’t be saved</span>
}
