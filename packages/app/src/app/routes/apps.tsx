import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ArrowUpRight01Icon, CircleArrowUp02Icon, CloudOffIcon, Delete02Icon, MoreHorizontalIcon, PencilEdit02Icon, Robot02Icon, SquareLock02Icon, UnavailableIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { appState } from '@openhut/common/team-app.ts'
import { hasParentEntry } from '@/app/routes'
import { AppsEmpty } from '@/app/routes/apps-empty'
import { Face } from '@/components/bot-face'
import { ConfirmDialog } from '@/components/confirm-button'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { PhoneNav } from '@/components/phone-nav'
import { PhoneHeader } from '@/components/push-list'
import { DOCK_FROM } from '@/components/split-panel'
import { AppIcon, AppNote, AppTitle, connectCloudflare, manageApp, ManageApp, useAppBy } from '@/components/team-app-card'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSubmenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { I } from '@/components/ui/icon'
import { DesktopNav, PageHeader } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip } from '@/components/ui/tooltip'
import { artifactPath, askPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useIsAdmin, useMe, useOwner } from '@/db/people'
import { assigning, deletingApp, useTeamApps, type TeamApp } from '@/db/team-apps'
import { RunningApp } from '@/features/artifacts'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { navigate } from '@/lib/router'
import { useScrollMemory } from '@/lib/scroll-memory'
import { cn } from '@/lib/utils'

const backToApps = () => hasParentEntry(history.state?.from, '/apps') ? history.back() : navigate('/apps', true)

function editApp({ bot, artifact }: TeamApp) {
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
  const [deleting, setDeleting] = useState<TeamApp>()
  const remove = useMutation(deletingApp)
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
    <p className="m-0 text-sm text-balance text-mute">{app && !app.version ? `${app.title} isn’t deployed yet.` : 'This app was removed, or you can’t open it.'}</p>
    <Button variant="secondary" onClick={backToApps}>Back to Apps</Button>
  </section>
  const empty = !!apps.data && !list.length
  const title = <><span className={cn(!phone && 'text-2xl font-semibold')}>Apps</span>{list.length > 0 && <span className="font-normal text-mute tabular-nums">{list.length}</span>}</>
  const cloudflare = admin && base && <Button variant="ghost" size="sm" onClick={connectCloudflare}><Glyph name="cloudflare" size={18} />Cloudflare</Button>
  return <section aria-label="Apps" className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <title>Apps · OpenHut</title>
    {phone && <PhoneHeader back label="Apps" title={title} onClose={back} action={cloudflare} />}
    {!phone && !empty && <PageHeader as="h1" title={title} actions={cloudflare} className="mx-auto mt-16 mb-6 w-full max-w-[820px] px-8 select-none" />}
    <div ref={setScroller} className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      {!apps.data && <LoadError of={apps} line="Couldn’t load your apps." />}
      {admin && !base && list.length > 0 && <ConnectCard />}
      {empty ? known && bots && <AppsEmpty bots={bots} admin={admin} connected={!!base} />
        : <div aria-busy={apps.isPending} className="mx-auto grid w-full max-w-[820px] shrink-0 grid-cols-[repeat(auto-fill,minmax(160px,1fr))] items-start gap-2 px-6 pb-16 phone:px-2">
          {apps.isPending && [0, 1, 2, 3].map((each) => <span key={each} className="flex animate-late flex-col items-center gap-4 pt-4 pb-12"><Skeleton className="size-18 rounded-2xl" /><Skeleton className="h-3 w-24" /></span>)}
          {list.map((each) => <AppTile key={each.id} app={each} admin={admin} base={base} onDelete={setDeleting} />)}
        </div>}
    </div>
    {deleting && <ConfirmDialog open onOpenChange={(open) => { if (!open) setDeleting(undefined) }}
      question={`Delete ${deleting.title}?`}
      detail={deleting.live
        ? 'This permanently deletes the app and its drafts from OpenHut. Its link stops working for everyone. Code and data in Cloudflare stay there.'
        : 'This removes the app from OpenHut for everyone. You can’t undo this.'}
      action="Delete" onConfirm={() => remove.mutateAsync(deleting)} />}
  </section>
}

function useAssignLabel(app: TeamApp) {
  const admin = useIsAdmin()
  const me = useOwner()
  const bots = useBots().data
  if (!admin && app.owner?.email !== me) return undefined
  if (app.bot) return 'Change bot'
  return bots?.length ? 'Assign a bot' : undefined
}

function BotChoices({ app, onPick }: { app: TeamApp; onPick?: () => void }) {
  const bots = useBots().data ?? []
  const assign = useMutation(assigning(app))
  const choice = (id: string) => ({
    closeOnClick: true,
    checked: app.bot === id,
    onCheckedChange: () => {
      if (app.bot === id) return
      onPick?.()
      assign.mutate(id)
    },
  })
  return <>
    {bots.map((bot) => <DropdownMenuCheckboxItem key={bot.id} {...choice(bot.id)}><Face bot={bot} size={20} state="idle" still /><span className="min-w-0 truncate">{bot.name}</span></DropdownMenuCheckboxItem>)}
    {bots.length > 0 && <DropdownMenuSeparator />}
    <DropdownMenuCheckboxItem {...choice('')}><I icon={UnavailableIcon} size={20} />No bot</DropdownMenuCheckboxItem>
  </>
}

function ConnectCard() {
  return <div className="mx-auto w-full max-w-[820px] shrink-0 px-8 pb-6 phone:px-4">
    <div className="flex items-center gap-4 rounded-lg border-[0.5px] border-hair bg-card p-4 phone:flex-col phone:items-stretch">
      <span className="flex phone:hidden"><Glyph name="cloudflare" size={32} /></span>
      <div className="min-w-0 flex-1">
        <h2 className="m-0 text-base font-medium">Put your apps live</h2>
        <p className="m-0 mt-0.5 text-sm text-mute">Connect Cloudflare once. Your team opens apps behind its own sign-in.</p>
      </div>
      <div className="shrink-0"><Button size="block" onClick={connectCloudflare}><span className="hidden phone:flex"><Glyph name="cloudflare" size={20} /></span>Connect Cloudflare</Button></div>
    </div>
  </div>
}

function AppTile({ app, admin, base, onDelete }: { app: TeamApp; admin: boolean; base?: string | null; onDelete: (app: TeamApp) => void }) {
  const { url, update, status } = appState(app, base)
  const by = useAppBy(app, 26)
  const assign = useAssignLabel(app)
  const deployed = app.version > 0
  const edit = deployed && by?.bot
  const access = url && admin
  const canDelete = admin && !!app.release
  const who = by && (by.bot ? `${by.name} looks after this app` : `${by.name} owns this app`)
  const link = { href: deployed ? url ?? `/apps/${app.id}` : undefined, target: url && '_blank', rel: url && 'noopener noreferrer' }
  const manage = () => navigate(manageApp('/apps', app.id), true)
  const face = <span className="grid size-7.5 place-items-center rounded-full bg-canvas">{by?.face ?? <I icon={Robot02Icon} size={18} />}</span>
  return <div className={cn('relative flex min-w-0 flex-col items-center rounded-xl px-2 pt-4 pb-2 text-center select-none', deployed && 'transition-colors hover:bg-hover has-data-popup-open:bg-hover')}>
    <div className="relative">
      <AppIcon app={app} className={cn('size-18 rounded-2xl text-2xl', !deployed && 'opacity-50')} />
      <span className="absolute -right-2.5 -bottom-2.5 z-1 flex phone:-right-4 phone:-bottom-4">
        {assign ? <DropdownMenu>
          <Tooltip side="right" label={who ?? 'Assign a bot'}><DropdownMenuTrigger render={<Button variant="ghost" size="icon" round />} aria-label={[who ?? 'No bot looks after this app', app.title, assign].join('. ')}>{face}</DropdownMenuTrigger></Tooltip>
          <DropdownMenuContent aria-label={app.title} align="center">
            <DropdownMenuLabel>{assign}</DropdownMenuLabel>
            <BotChoices app={app} />
          </DropdownMenuContent>
        </DropdownMenu> : who && <Tooltip side="right" label={who}><a {...link} tabIndex={-1} aria-hidden draggable={false} className="p-px">{face}</a></Tooltip>}
      </span>
    </div>
    <a id={app.id} {...link} draggable={false} title={app.title} className={cn('mt-3 line-clamp-1 max-w-full text-sm font-medium wrap-anywhere no-underline underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:underline phone:line-clamp-2', deployed ? 'text-ink' : 'text-mute')}>
      {app.title}
      {who && <span className="sr-only">, {who}</span>}
      {url && <span className="sr-only">, opens in a new tab</span>}
    </a>
    {!url && <span className="mt-0.5 flex h-5 items-center gap-1 text-caption text-mute"><I icon={deployed ? PencilEdit02Icon : CloudOffIcon} size={14} />{status}</span>}
    {access && update && <Button variant="quiet" className="z-1 mt-0.5" aria-label={`Update ready for ${app.title}. Review it`} onClick={manage}><I icon={CircleArrowUp02Icon} size={14} />Update ready</Button>}
    {(edit || assign || access || canDelete) && <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" round className="absolute top-2 left-1/2 z-1 ml-10 phone:ml-9" />} aria-label={`More options for ${app.title}`} title="More">
        <I icon={MoreHorizontalIcon} size={18} />
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={app.title} align="end">
        {edit && <DropdownMenuItem onClick={() => editApp(app)}><I icon={PencilEdit02Icon} />Edit</DropdownMenuItem>}
        {assign && <DropdownMenuSubmenu label={assign} icon={<I icon={Robot02Icon} />}><BotChoices app={app} /></DropdownMenuSubmenu>}
        {access && <DropdownMenuItem onClick={manage}><I icon={SquareLock02Icon} />{update ? 'Review update' : 'Access'}</DropdownMenuItem>}
        {canDelete && (edit || assign || access) && <DropdownMenuSeparator />}
        {canDelete && <DropdownMenuItem variant="destructive" onClick={() => onDelete(app)}><I icon={Delete02Icon} />Delete…</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>}
  </div>
}

function OpenApp({ app, artifactId, bot, url }: { app: TeamApp; artifactId: string; bot?: Bot; url?: string }) {
  const phone = useMedia(PHONE)
  const assign = useAssignLabel(app)
  const [picked, setPicked] = useState(false)
  const live = url && <Button variant="quiet" href={url} target="_blank" rel="noopener noreferrer">Open live app<I icon={ArrowUpRight01Icon} size={12} /></Button>
  return <section aria-label={app.title} className="@container flex min-w-0 flex-1 flex-col bg-canvas select-none">
    <title>{`${app.title} · OpenHut`}</title>
    <AppBar title={<><AppTitle app={app} as="h1" />{!phone && live && <span className="@max-[640px]:hidden">{live}</span>}</>}
      actions={<>
        {bot && <Button variant="secondary" size="sm" autoFocus={picked || !!history.state?.asked} onClick={() => editApp(app)} aria-label={`Edit with ${bot.name}`}><Face bot={bot} size={18} state="idle" still /><span className="underline-offset-4 in-focus-visible:underline">Edit</span></Button>}
        {!app.bot && assign && <DropdownMenu>
          <DropdownMenuTrigger autoFocus={picked} render={<Button variant="secondary" size="sm" />} aria-label={assign}><span>Assign<span className="@max-[560px]:hidden"> a bot</span></span></DropdownMenuTrigger>
          <DropdownMenuContent aria-label={assign} align="end"><BotChoices app={app} onPick={() => setPicked(true)} /></DropdownMenuContent>
        </DropdownMenu>}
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
