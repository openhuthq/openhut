import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ArrowUpRight01Icon, CloudOffIcon, CloudUploadIcon, Delete02Icon, MoreHorizontalIcon, PencilEdit02Icon, Robot02Icon, SquareLock02Icon, UnavailableIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { appState } from '@openhut/common/team-app.ts'
import { hasParentEntry } from '@/app/routes'
import { AppsEmpty, askForApp } from '@/app/routes/apps-empty'
import { Face } from '@/components/bot-face'
import { ConfirmDialog } from '@/components/confirm-button'
import { LoadError } from '@/components/error-note'
import { Glyph } from '@/components/glyph'
import { PhoneNav } from '@/components/phone-nav'
import { PhoneHeader } from '@/components/push-list'
import { DOCK_FROM } from '@/components/split-panel'
import { AppIcon, AppNote, AppTitle, connectCloudflare, manageApp, ManageApp, useAppBy } from '@/components/team-app-card'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSubmenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { I } from '@/components/ui/icon'
import { DesktopNav, PageHeader, ScreenHeader } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip } from '@/components/ui/tooltip'
import { artifactPath, askPath, botPath } from '@/config/paths'
import { useBots } from '@/db/bots'
import { useIsAdmin, useMe, useOwner } from '@/db/people'
import { assigning, deletingApp, unpublishingApp, useTeamApps, type TeamApp } from '@/db/team-apps'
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
  const apps = useTeamApps(true, true)
  const bots = useBots().data
  const known = !!useMe().data
  const admin = useIsAdmin()
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const [deleting, setDeleting] = useState<TeamApp>()
  const remove = useMutation(deletingApp)
  const [offline, setOffline] = useState<TeamApp & { host: string }>()
  const unpublish = useMutation(unpublishingApp)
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
  const maker = bots?.[0]
  const actions = <>
    {admin && base && <Button variant="ghost" size="sm" onClick={connectCloudflare}><Glyph name="cloudflare" size={18} />Cloudflare</Button>}
    {maker && <Button size="sm" href={botPath({ botId: maker.id })} onClick={() => askForApp(maker.id)}>New app</Button>}
  </>
  return <section aria-label="Apps" className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <title>Apps · OpenHut</title>
    {phone && <PhoneHeader back label="Apps" title={<>Apps{list.length > 0 && <span className="font-normal text-mute tabular-nums">{list.length}</span>}</>} onClose={back} action={actions} />}
    {!phone && !empty && <ScreenHeader title="Apps" count={list.length} actions={actions} />}
    <div ref={setScroller} className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      {!apps.data && <LoadError of={apps} line="Couldn’t load your apps." />}
      {admin && !base && list.length > 0 && <ConnectCard />}
      {empty ? known && bots && <AppsEmpty bots={bots} admin={admin} connected={!!base} />
        : <div aria-busy={apps.isPending} className="mx-auto grid w-full max-w-[784px] shrink-0 grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3 px-8 pb-16 phone:px-4">
          {apps.isPending && [0, 1, 2, 3].map((each) => <span key={each} className="flex animate-late items-center gap-3 rounded-xl border border-hair p-4"><Skeleton className="size-11 rounded-lg" /><span className="grid gap-2"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3 w-14" /></span></span>)}
          {list.map((each) => <AppTile key={each.id} app={each} admin={admin} base={base} onDelete={setDeleting} onUnpublish={setOffline} />)}
        </div>}
    </div>
    {deleting && <ConfirmDialog open onOpenChange={(open) => { if (!open) setDeleting(undefined) }}
      question={`Delete ${deleting.title}?`}
      detail={deleting.live
        ? 'This permanently deletes the app and its drafts from OpenHut. Its link stops working for everyone. Code and data in Cloudflare stay there.'
        : 'This removes the app from OpenHut for everyone. You can’t undo this.'}
      action="Delete" onConfirm={() => remove.mutateAsync(deleting)} />}
    {offline && <ConfirmDialog open onOpenChange={(open) => { if (!open) setOffline(undefined) }}
      question={`Unpublish ${offline.title}?`} detail="It stops working right away for everyone. Its saved data stays. Any keys you added are deleted."
      action="Unpublish" onConfirm={() => unpublish.mutateAsync(offline)} />}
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
  return <div className="mx-auto w-full max-w-[784px] shrink-0 px-8 pb-6 phone:px-4">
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

function AppTile({ app, admin, base, onDelete, onUnpublish }: { app: TeamApp; admin: boolean; base?: string | null; onDelete: (app: TeamApp) => void; onUnpublish: (app: TeamApp & { host: string }) => void }) {
  const { url, update, status, step } = appState(app, base)
  const by = useAppBy(app, 20)
  const assign = useAssignLabel(app)
  const deployed = app.version > 0
  const edit = deployed && by?.bot
  const access = deployed && admin
  const canDelete = admin && !!app.release
  const who = by && (by.bot ? `${by.name} looks after this app` : `${by.name} owns this app`)
  const running = !update && url
  const link = { href: running || `/apps/${app.id}`, ...(running && { target: '_blank', rel: 'noopener noreferrer' }) }
  const manage = () => navigate(manageApp('/apps', app.id), true)
  const failed = app.deployment === 'failed'
  const review = admin && update && !app.deployment
  const dot = <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', url ? 'bg-hue-green' : 'bg-mute-2', (review || app.deployment) && 'bg-hue-amber', failed && 'bg-hue-red')} />
  return <div className={cn('relative flex min-w-0 items-center gap-4 rounded-xl border border-hair py-4 pr-2.5 pl-4 select-none phone:pr-1', deployed && 'transition-colors hover:border-mid')}>
    <div className="relative shrink-0">
      <AppIcon app={app} className="size-11 rounded-lg text-lg" />
      {who && <Tooltip label={who}>
        <span className="absolute -right-1 -bottom-1 z-1 grid size-6 place-items-center rounded-full bg-canvas">{by.face}</span>
      </Tooltip>}
    </div>
    <div className="grid min-w-0 flex-1 gap-0.5">
      <a id={app.id} {...link} draggable={false} title={app.title} className="truncate font-medium text-ink no-underline underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:underline">
        {app.title}
        {who && <span className="sr-only">, {who}</span>}
        {running && <span className="sr-only">, opens in a new tab</span>}
      </a>
      {failed && admin ? <Button variant="quiet" className="z-1 w-fit" aria-label={`Publish failed for ${app.title}. Review and retry`} onClick={manage}>{dot}Publish failed · Retry</Button>
        : step ? <span role="status" title={step} className="flex min-w-0 items-center gap-1.5 text-caption text-mute">{dot}<span>{status} · {failed ? 'Ask an admin to retry' : 'Checking link'}</span></span>
        : review ? <Button variant="quiet" className="z-1 w-fit" aria-label={`${status}. Publish ${app.title}`} onClick={manage}>{dot}{status} · Publish</Button>
        : <span className="flex items-center gap-1.5 text-caption text-mute">{dot}{url ? 'Live' : status}{running && <I icon={ArrowUpRight01Icon} size={12} />}</span>}
    </div>
    {(edit || assign || access || canDelete) && <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="z-1" />} aria-label={`More options for ${app.title}`} title="More">
        <I icon={MoreHorizontalIcon} size={18} />
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={app.title} align="end">
        {edit && <DropdownMenuItem onClick={() => editApp(app)}><I icon={PencilEdit02Icon} />Edit</DropdownMenuItem>}
        {assign && <DropdownMenuSubmenu label={assign} icon={<I icon={Robot02Icon} />}><BotChoices app={app} /></DropdownMenuSubmenu>}
        {access && <DropdownMenuItem onClick={manage}><I icon={running ? SquareLock02Icon : CloudUploadIcon} />{running ? 'Share' : 'Publish…'}</DropdownMenuItem>}
        {url && update && <DropdownMenuItem onClick={() => window.open(url, '_blank', 'noopener')}><I icon={ArrowUpRight01Icon} />Open live app</DropdownMenuItem>}
        {canDelete && (edit || assign || access) && <DropdownMenuSeparator />}
        {canDelete && url && <DropdownMenuItem onClick={() => onUnpublish({ ...app, host: new URL(url).host })}><I icon={CloudOffIcon} />Unpublish…</DropdownMenuItem>}
        {canDelete && <DropdownMenuItem variant="destructive" onClick={() => onDelete(app)}><I icon={Delete02Icon} />Delete…</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>}
  </div>
}

function OpenApp({ app, artifactId, bot, url }: { app: TeamApp; artifactId: string; bot?: Bot; url?: string }) {
  const phone = useMedia(PHONE)
  const assign = useAssignLabel(app)
  const [picked, setPicked] = useState(false)
  const live = url && <Button variant="quiet" href={url} target="_blank" rel="noopener noreferrer" aria-label="Open live app"><span className="@max-[640px]:hidden">Open live app</span><I icon={ArrowUpRight01Icon} size={12} /></Button>
  return <section aria-label={app.title} className="@container flex min-w-0 flex-1 flex-col bg-canvas select-none">
    <title>{`${app.title} · OpenHut`}</title>
    <AppBar title={<><AppTitle app={app} as="h1" />{!phone && live}</>}
      actions={<>
        {bot && <Button variant="ghost" size="sm" autoFocus={picked || !!history.state?.asked} onClick={() => editApp(app)} aria-label={`Edit with ${bot.name}`}><Face bot={bot} size={18} state="idle" still /><span className="underline-offset-4 in-focus-visible:underline">Edit</span></Button>}
        {!app.bot && assign && <DropdownMenu>
          <DropdownMenuTrigger autoFocus={picked} render={<Button variant="ghost" size="sm" />} aria-label={assign}><span>Assign<span className="@max-[560px]:hidden"> a bot</span></span></DropdownMenuTrigger>
          <DropdownMenuContent aria-label={assign} align="end"><BotChoices app={app} onPick={() => setPicked(true)} /></DropdownMenuContent>
        </DropdownMenu>}
        <ManageApp app={app} variant={url && app.live === app.version ? 'ghost' : 'default'} />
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
