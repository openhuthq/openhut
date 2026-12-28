import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { appState } from '@openhut/common/team-app.ts'
import { hasParentEntry } from '@/app/routes'
import { AppsEmpty } from '@/app/routes/apps-empty'
import { Face } from '@/components/bot-face'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { PhoneNav } from '@/components/phone-nav'
import { PhoneHeader } from '@/components/push-list'
import { DOCK_FROM } from '@/components/split-panel'
import { AppIcon, AppNote, AppTitle, connectCloudflare, manageApp, ManageApp } from '@/components/team-app-card'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { I } from '@/components/ui/icon'
import { DesktopNav, PageHeader } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { artifactPath, askPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useIsAdmin, useMe } from '@/db/people'
import { useTeamApps, type TeamApp } from '@/db/team-apps'
import { RunningApp } from '@/features/artifacts'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { navigate } from '@/lib/router'
import { useScrollMemory } from '@/lib/scroll-memory'
import { cn } from '@/lib/utils'

const backToApps = () => hasParentEntry(history.state?.from, '/apps') ? history.back() : navigate('/apps', true)

function askForChange({ bot, artifact }: TeamApp) {
  history.replaceState({ ...history.state, asked: true }, '')
  const width = document.querySelector('[data-page]')?.clientWidth ?? 0
  if (artifact && innerWidth > 900 && width >= DOCK_FROM) return navigate(artifactPath({ botId: bot, threadId: bot, artifactId: artifact }))
  navigate(askPath({ botId: bot, artifactId: artifact }))
  history.replaceState({ from: '/apps' }, '')
}

export function AppsPage({ appId }: { appId?: string }) {
  const apps = useTeamApps()
  const bots = useBots().data
  const known = !!useMe().data
  const admin = useIsAdmin()
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  useScrollMemory({ key: 'apps', element: scroller })
  const shown = useRef(appId)
  useEffect(() => {
    const left = shown.current
    shown.current = appId
    if (left === appId) return
    const target = appId ? document.querySelector<HTMLElement>('[data-page] [data-back]') : document.getElementById(left ?? '')
    target?.focus({ preventScroll: true })
  }, [appId])
  const list = apps.data?.apps ?? []
  const base = apps.data?.base
  const app = list.find((each) => each.id === appId)
  if (app?.artifact) return <OpenApp app={app} artifactId={app.artifact} bot={bots?.find((each) => each.id === app.bot)} url={appState(app, base).url} />
  if (appId && apps.isPending) return <section aria-label="Apps" aria-busy className="flex min-w-0 flex-1 flex-col bg-canvas">
    <AppBar title={<span className="flex w-full animate-late items-center gap-2"><Skeleton className="size-6" /><Skeleton className="h-3 w-28" /></span>} />
  </section>
  if (appId && apps.data) return <section aria-label="Apps" className="flex flex-1 flex-col items-center justify-center gap-4 bg-canvas p-8 text-center">
    <title>Apps · OpenHut</title>
    <p className="m-0 text-sm text-balance text-mute">This app was removed, or you can’t open it.</p>
    <Button variant="secondary" onClick={backToApps}>Back to Apps</Button>
  </section>
  const empty = !!apps.data && !list.length
  const title = <>Apps {list.length > 0 && <span className="font-normal text-mute tabular-nums phone:text-sm">{list.length}</span>}</>
  const cloudflare = admin && list.length > 0 && <span className="contents"><Button variant="ghost" size="sm" className="-mr-2.5 phone:-mr-3" onClick={connectCloudflare} aria-label={base ? 'Cloudflare' : 'Connect Cloudflare'}>
    <Glyph name="cloudflare" size={18} />{base ? 'Cloudflare' : phone ? 'Connect' : 'Connect Cloudflare'}
  </Button></span>
  return <section aria-label="Apps" className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <title>Apps · OpenHut</title>
    {phone && <PhoneHeader back label="Apps" title={title} onClose={back} action={cloudflare} />}
    <div ref={setScroller} className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      {!phone && !empty && <div className="mx-auto mt-[76px] mb-[22px] flex w-full max-w-[592px] shrink-0 items-center justify-between px-8 select-none">
        <h1 className="m-0 text-[24px]/[32px] font-semibold tracking-[-.03em]">{title}</h1>
        {cloudflare}
      </div>}
      {!apps.data && <LoadError of={apps} line="Couldn’t load your apps." />}
      {empty ? known && bots && <AppsEmpty bots={bots} admin={admin} connected={!!base} />
        : <div className="mx-auto -mt-1.5 grid w-full max-w-[592px] shrink-0 grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-y-3 px-6.5 pb-16 phone:mt-0 phone:grid-cols-2 phone:px-2.5">
          {apps.isPending && [0, 1, 2, 3].map((each) => <span key={each} className="flex animate-late flex-col gap-3 p-1.5"><Skeleton className="size-18 rounded-xl" /><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-1/2" /></span>)}
          {list.map((each) => <AppTile key={each.id} app={each} owner={bots?.find((one) => one.id === each.bot)} admin={admin} base={base} />)}
        </div>}
    </div>
  </section>
}

function AppTile({ app, owner, admin, base }: { app: TeamApp; owner?: Bot; admin: boolean; base?: string | null }) {
  const { url, update } = appState(app, base)
  const line = [url ? update && admin && 'Update' : 'Draft', owner?.name].filter(Boolean).join(' · ')
  return <div className="relative flex min-w-0">
    <a id={app.id} draggable={false} title={app.title} href={url ?? `/apps/${app.id}`} target={url && '_blank'} rel={url && 'noopener noreferrer'}
      className="group flex min-w-0 flex-1 flex-col items-start rounded-lg p-1.5 text-ink no-underline transition-colors duration-150 select-none hover:bg-hover focus-visible:bg-picked active:bg-mid">
      <span className="relative transition-transform duration-150 ease-(--ease-spring) motion-safe:group-hover:-translate-y-0.5 motion-safe:group-active:translate-y-0 motion-safe:group-active:scale-95">
        <AppIcon app={app} className={cn('size-18 rounded-xl text-2xl', url && 'mask-[radial-gradient(circle_at_62px_62px,transparent_14px,#000_14.5px)]')} />
        {url && <I icon={ArrowUpRight01Icon} size={18} className="absolute right-0 bottom-0 text-mute" />}
      </span>
      <span className="mt-2.5 line-clamp-3 text-sm font-medium text-balance wrap-anywhere underline-offset-4 group-focus-visible:underline">{app.title}</span>
      {line && <span className="mt-1 -mr-1.5 flex items-center gap-1 self-stretch text-caption text-mute">{owner && <Face bot={owner} size={18} state="idle" still />}<span className="truncate">{line}</span></span>}
      {url && <span className="sr-only">Opens in a new tab</span>}
    </a>
    {url && (owner || admin) && <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="absolute top-1.5 left-20.5" />} aria-label={`More for ${app.title}`} title="More"><I icon={MoreHorizontalIcon} size={16} /></DropdownMenuTrigger>
      <DropdownMenuContent aria-label={`More for ${app.title}`} anchored>
        {owner && <DropdownMenuItem onClick={() => askForChange(app)}>Ask for a change</DropdownMenuItem>}
        {admin && <DropdownMenuItem onClick={() => navigate(manageApp('/apps', app.id), true)}>{update ? 'Review update' : 'Access'}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>}
  </div>
}

function OpenApp({ app, artifactId, bot, url }: { app: TeamApp; artifactId: string; bot?: Bot; url?: string }) {
  const phone = useMedia(PHONE)
  const live = url && <Button variant="quiet" href={url} target="_blank" rel="noopener noreferrer">Open live app<I icon={ArrowUpRight01Icon} size={12} /></Button>
  return <section aria-label={app.title} className="@container flex min-w-0 flex-1 flex-col bg-canvas select-none">
    <title>{`${app.title} · OpenHut`}</title>
    <AppBar title={<><AppTitle app={app} as="h1" />{!phone && live && <span className="@max-[640px]:hidden">{live}</span>}</>}
      actions={<>
        {bot && <Button variant="secondary" size="sm" autoFocus={!!history.state?.asked} onClick={() => askForChange(app)} aria-label={`Ask ${bot.name} for a change`}><Face bot={bot} size={18} state="idle" still /><span className="underline-offset-4 in-focus-visible:underline">Ask<span className="@max-[560px]:hidden"> for a change</span></span></Button>}
        <ManageApp app={app} variant="secondary" />
      </>} />
    {phone && <p className="@container m-0 flex flex-wrap items-baseline gap-x-2 border-b border-hair pr-4 pb-2 pl-16"><AppNote app={app} />{live}</p>}
    <div className="min-h-0 flex-1"><RunningApp artifactId={artifactId} /></div>
  </section>
}

function AppBar({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  const phone = useMedia(PHONE)
  const Nav = phone ? PhoneNav : DesktopNav
  return <PageHeader as="div" title={title} actions={actions} leading={<Nav back label="Back to Apps" onClick={backToApps} />}
    className={phone ? 'mb-0 gap-1 phone:grid-cols-[auto_minmax(0,1fr)_auto] phone:justify-items-start' : 'mb-0 border-b border-hair px-2'} />
}
