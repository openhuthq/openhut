import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { instantMotion } from '@/lib/motion'
import { I } from '@/components/ui/icon'
import { PlusSignIcon, SidebarLeftIcon } from '@hugeicons/core-free-icons'
import { Tooltip } from '@/components/ui/tooltip'
import { PhoneBack } from '@/lib/layout'
import { NetworkBanner } from '@/components/network-banner'
import { syncBadge } from '@/lib/desktop'
import { fromOtherPage, hasParentEntry, routeOf, type Route } from '@/app/routes'
import { useQueryClient } from '@tanstack/react-query'
import { WORK_KEY } from '@/lib/query-keys'
import { botPath } from '@/config/paths'
import { useBots, useShareLocalFaces } from '@/db/bots'
import { BotView } from '@/app/routes/bot'
import { LoadError } from '@/components/error-note'
import { Mark } from '@/components/mark'
import { BotTrio } from '@/features/auth'
import { Button } from '@/components/ui/button'
import { FooterLinks, Sidebar, You, type Contact } from '@/app/layout/sidebar'
import { threads as threadStore, useThreads } from '@/db/threads'
import { sidebarOrder } from '@/app/layout/sidebar-order'
import { byCreation, previewOf } from '@/app/layout/bot-progress'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, usePath } from '@/lib/router'
import { cn } from '@/lib/utils'
import { ErrorBoundary, lazyView } from '@/components/error-boundary'
import { ASK_KINDS } from '@/app/asks'
import { NewBotDialog } from '@/features/bots'
import { Inbox, OneAsk, useInboxCount } from '@/features/inbox'
import { NewBotSteps } from '@/features/models'
import { TemplatesDialog } from '@/features/templates'
import { SecurityDemo, WorkBoard } from '@/features/work'

const TeamApps = lazyView(() => import('./team-apps').then(module => module.TeamApps))

export type ShellRoute = Extract<Route, { page: 'home' } | { page: 'bot' } | { page: 'inbox' } | { page: 'work' } | { page: 'missing' }>

export function Shell({ route }: { route: ShellRoute }) {
  const bots = useBots()
  useShareLocalFaces(bots.data)
  const inboxCount = useInboxCount()
  useEffect(() => { syncBadge(inboxCount) }, [inboxCount])
  const threads = useThreads()
  const client = useQueryClient()
  const wake = threads.data?.reduce((next, thread) => thread.snoozedUntil ? Math.min(next, Date.parse(thread.snoozedUntil)) : next, Infinity)
  useEffect(() => {
    if (!wake || !Number.isFinite(wake)) return
    const timer = setTimeout(() => {
      void threadStore.again()
      void client.invalidateQueries({ queryKey: WORK_KEY })
    }, Math.min(2_147_483_647, Math.max(1000, wake - Date.now())))
    return () => clearTimeout(timer)
  }, [client, wake, threads.dataUpdatedAt])
  const [collapsed, setCollapsed] = useState(savedCollapsed)
  useEffect(() => saveCollapsed(collapsed), [collapsed])
  const opened = useOpen()
  const phone = useMedia(PHONE)
  const hidden = collapsed && !phone
  function toggleSidebar(pointer: boolean) {
    const toggle = () => setCollapsed((on) => !on)
    if (!pointer || instantMotion() || !document.startViewTransition || !CSS.supports('selector(:active-view-transition-type(sidebar-open))')) return toggle()
    document.startViewTransition({
      types: [hidden ? 'sidebar-open' : 'sidebar-close'],
      update: () => flushSync(toggle),
    })
  }
  const order = useRef<string[]>([])
  const activeId = route.page === 'bot' ? route.botId : undefined
  const threadId = route.page === 'bot' ? route.threadId : undefined
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey)) return
    if (event.key === '\\') { event.preventDefault(); toggleSidebar(true) }
    const nth = /^[1-9]$/.test(event.key) ? order.current[Number(event.key) - 1] : undefined
    if (nth) { event.preventDefault(); navigate(nth) }
  })
  useEffect(() => {
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [])
  // Only the bot that leads a thread asks for you. Its helpers stay quiet.
  const created: Contact[] = byCreation((bots.data ?? []).map((bot) => {
    const main = threads.data?.find((thread) => thread.id === bot.id)
    const list = threads.data?.filter((thread) => !thread.archived && !thread.snoozedUntil && thread.agentId === bot.id) ?? []
    return { agent: bot, main, href: botPath({ botId: bot.id }), threads: list, preview: previewOf({ bot, threads: main ? [main] : [] }).text }
  }))
  const contacts = sidebarOrder(created)
  const newBot = () => navigate(activeId ? botPath({ botId: activeId, dialog: 'new' }) : '/new')
  order.current = contacts.map(({ href }) => href)
  if (bots.error && !bots.data && route.page === 'home') return <div className="grid h-dvh place-items-center overflow-y-auto"><LoadError of={bots} /></div>
  const retryRoster = bots.error ? () => void bots.refetch() : threads.error ? () => void threads.refetch() : undefined
  const nested = route.page === 'bot' && !!threadId
  const back = () => {
    if (fromOtherPage()) return history.back()
    const parent = nested && activeId ? botPath({ botId: activeId }) : '/'
    if (hasParentEntry(history.state?.from, parent)) history.back()
    else navigate(parent, true)
  }
  const dialogs = <>
    {opened === 'security-demo' && <SecurityDemo onClose={() => open()} />}
    {opened === 'team-apps' && <TeamApps onClose={() => open()} />}
    {opened?.startsWith('templates') && <TemplatesDialog opened={opened} onClose={() => open()} onScratch={newBot} />}
  </>
  if (route.page === 'home' && bots.data?.length === 0) return <PhoneBack value={back}>
    <NetworkBanner />
    <FirstBot />
    {route.adding && <NewBotDialog onClose={() => navigate('/')} modelSteps={NewBotSteps} />}
    {dialogs}
  </PhoneBack>
  return <div data-collapsed={hidden || undefined} className="group/shell relative flex h-dvh overflow-hidden bg-sidebar pt-[calc(env(safe-area-inset-top)+var(--titlebar,0px))] pb-[env(safe-area-inset-bottom)] text-left phone:bg-canvas phone:pr-[env(safe-area-inset-right)] phone:pl-[env(safe-area-inset-left)]">
    <NetworkBanner />
    <Tooltip side={hidden ? 'right' : 'bottom'} label={hidden ? 'Show sidebar ⌘\\' : 'Hide sidebar ⌘\\'}>
      <Button size="icon" variant="ghost" aria-label={hidden ? 'Show sidebar' : 'Hide sidebar'} aria-expanded={!hidden}
        onClick={(event) => toggleSidebar(event.detail > 0)}
        className={cn('sidebar-toggle phone:hidden absolute top-[calc(env(safe-area-inset-top)+var(--titlebar,0px)+16px)] z-30', hidden ? 'left-6' : 'left-4')}>
        <I icon={SidebarLeftIcon} size={18} />
      </Button>
    </Tooltip>
    {(!phone || route.page === 'home') && <ErrorBoundary><Sidebar shortcuts={order} contacts={bots.data && (threads.data || threads.error) ? contacts : undefined} retry={retryRoster} activeId={activeId} collapsed={hidden} onNew={newBot} /></ErrorBoundary>}
    <PhoneBack value={back}>
    <div data-page className="shell-content relative flex min-w-0 flex-1 overflow-hidden min-[641px]:my-3 min-[641px]:mr-3 min-[641px]:rounded-xl min-[641px]:border min-[641px]:border-hair desktop:m-0 desktop:-mt-(--titlebar) desktop:rounded-none desktop:border-0 desktop:border-l">
    <ErrorBoundary page key={activeId ?? route.page}>
      {route.page === 'bot' && <BotView key={route.botId} botId={route.botId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} />}
      {route.page === 'home' && contacts[0] && <Home first={contacts[0]} ready={!!threads.data || threads.isError} adding={route.adding} />}
      {route.page === 'inbox' && <Inbox kinds={ASK_KINDS} Body={OneAsk} />}
      {route.page === 'work' && <WorkBoard />}
      {route.page === 'missing' && <Redirect to="/" />}
    </ErrorBoundary>
    </div>
    </PhoneBack>
    {dialogs}
  </div>
}

function Home({ first, ready, adding }: { first: Contact; ready: boolean; adding: boolean }) {
  const phone = useMedia(PHONE)
  if (routeOf(usePath()).page !== 'home') return null
  if (phone) return adding ? <NewBotDialog onClose={() => navigate('/')} modelSteps={NewBotSteps} /> : null
  if (adding) return <Redirect to={botPath({ botId: first.agent.id, dialog: 'new' })} />
  return ready ? <Redirect to={first.href} /> : null
}

function FirstBot() {
  return <div className="flex h-dvh flex-col overflow-y-auto bg-canvas pt-[calc(env(safe-area-inset-top)+var(--titlebar,0px))] pb-[env(safe-area-inset-bottom)]">
    <header className="flex shrink-0 items-center justify-between px-8 py-5 phone:px-4 phone:py-2">
      <span className="flex items-center gap-2 text-lg font-semibold tracking-[-.02em]"><Mark className="size-[22px]" />openhut</span>
      <nav className="flex items-center gap-2 phone:gap-0"><FooterLinks /><You /></nav>
    </header>
    <main className="my-auto flex flex-col items-center px-6 pt-10 pb-28 text-center phone:pb-24">
      <BotTrio />
      <h1 className="m-0 mt-8 text-[24px]/8 font-semibold tracking-[-.025em]">Create your first bot</h1>
      <p className="m-0 mt-2 max-w-80 text-base text-balance text-mute">Start with a template or tell your bot what you want it to do.</p>
      <div className="mt-6"><Button variant="ink" size="block" onClick={() => open('templates')}><I icon={PlusSignIcon} size={16} />New bot</Button></div>
    </main>
  </div>
}

const COLLAPSED_KEY = 'openhut.sidebar.collapsed'

function savedCollapsed() {
  try { return localStorage.getItem(COLLAPSED_KEY) === '1' } catch { return false }
}

function saveCollapsed(collapsed: boolean) {
  try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0') } catch { return }
}
