import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { instantMotion } from '@/lib/motion'
import { I } from '@/components/ui/icon'
import { Settings02Icon, SidebarLeftIcon } from '@hugeicons/core-free-icons'
import { Tooltip } from '@/components/ui/tooltip'
import { PhoneHeader } from '@/components/push-list'
import { usePhoneBack } from '@/lib/layout'
import { SceneLoading } from '@/components/empty-art'
import { PhonePage, rememberPhoneChat } from '@/app/layout/phone-page'
import { PhoneTabs } from '@/app/layout/phone-tabs'
import { NetworkBanner } from '@/components/network-banner'
import { registerPush, shown, syncBadge } from '@/lib/native'
import { routeOf, type Route } from '@/app/routes'
import { BASE } from '@/lib/base'
import { useOwner } from '@/db/people'
import { useQueryClient } from '@tanstack/react-query'
import { WORK_KEY } from '@/lib/query-keys'
import { botPath, threadRoute } from '@/config/paths'
import { useBots, useShareLocalFaces } from '@/db/bots'
import { BotView } from '@/app/routes/bot'
import { ErrorNote } from '@/components/error-note'
import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { Sidebar, type Contact } from '@/app/layout/sidebar'
import { threads as threadStore, useThreads } from '@/db/threads'
import { sidebarOrder } from '@/app/layout/sidebar-order'
import { memberOf } from '@/lib/places'
import { byCreation, previewOf } from '@/app/layout/bot-progress'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, usePath, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import { usePushReady } from '@/db/setup'
import { ErrorBoundary } from '@/components/error-boundary'
import { ASK_KINDS } from '@/app/asks'
import { NewBotDialog } from '@/features/bots'
import { Inbox, OneAsk, useInboxCount } from '@/features/inbox'
import { NewBotSteps } from '@/features/models'
import { TemplatesDialog } from '@/features/templates'
import { NewThread, ThreadsDialog } from '@/features/threads'
import { PhoneWork, WorkBoard } from '@/features/work'


export type ShellRoute = Extract<Route, { page: 'home' } | { page: 'bot' } | { page: 'inbox' } | { page: 'work' } | { page: 'new-thread' } | { page: 'settings' } | { page: 'missing' }>

type PhoneTab = 'home' | 'inbox' | 'work' | 'settings'

export function Shell({ route, settings }: { route: ShellRoute; settings?: ReactNode }) {
  const bots = useBots()
  useShareLocalFaces(bots.data)
  const ready = !!bots.data || bots.isError
  useEffect(() => { if (ready) return shown() }, [ready])
  const push = usePushReady()
  useEffect(() => { if (ready && push) void registerPush() }, [ready, push])
  const inboxCount = useInboxCount()
  useEffect(() => { syncBadge(inboxCount) }, [inboxCount])
  const path = usePath()
  useEffect(() => { if (route.page === 'bot') rememberPhoneChat(path) }, [route.page, path])
  const threads = useThreads()
  const owner = useOwner()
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
  const search = useSearch()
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
  const lastTab = useRef<PhoneTab>('home')
  if (route.page === 'home' || route.page === 'inbox' || route.page === 'work' || route.page === 'settings') lastTab.current = route.page
  const activeId = route.page === 'bot' ? route.botId : undefined
  const threadId = route.page === 'bot' ? route.threadId : undefined
  const remember = route.page === 'bot' && !route.dialog && !new URLSearchParams(search).has('new')
  useEffect(() => {
    if (!owner || !activeId || !remember) return
    const key = chatKey(owner, activeId)
    try {
      if (!threadId) localStorage.removeItem(key)
      else if (threads.data?.some((thread) => thread.id === threadId && thread.agentId === activeId && !thread.readOnly && !thread.snoozedUntil && !thread.archived)) localStorage.setItem(key, threadId)
    } catch {}
  }, [owner, activeId, remember, threadId, threads.data])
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
  const created: Contact[] = byCreation((bots.data ?? []).map((bot) => {
    const main = threads.data?.find((thread) => thread.id === bot.id)
    const list = threads.data?.filter((thread) => !thread.archived && !thread.snoozedUntil && memberOf({ thread, botId: bot.id })) ?? []
    let last: string | null = null
    try { last = localStorage.getItem(chatKey(owner, bot.id)) } catch {}
    const current = list.find((thread) => thread.agentId === bot.id && thread.id === last && !thread.readOnly) ?? main
    const href = threadRoute({ botId: bot.id, threadId: current?.id ?? bot.id })
    return { agent: bot, main, href, threads: list, preview: previewOf({ bot, threads: current ? [current] : [] }).text }
  }))
  const contacts = sidebarOrder(created)
  const newBot = () => navigate(activeId ? botPath({ botId: activeId, dialog: 'new' }) : '/new')
  order.current = contacts.map(({ href }) => href)
  const asked = new URLSearchParams(search).get('agent')
  const lead = contacts.find(({ agent: bot }) => bot.id === asked)?.agent ?? contacts[0]?.agent
  if (route.page === 'new-thread' && bots.data && !lead) return <Redirect to="/" />
  if (bots.error && !bots.data && route.page === 'home') return <div className="mx-auto flex h-dvh max-w-md flex-col items-center justify-center-safe gap-3 overflow-y-auto p-6">
    <ErrorNote message={bots.error.message} />
    <Button variant="secondary" disabled={bots.isFetching} onClick={() => void bots.refetch()}>Try again</Button>
  </div>
  const waiting = route.page === 'new-thread' && !lead && <WaitingForLead phone={phone} error={bots.error?.message} retry={() => void bots.refetch()} />
  const retryRoster = bots.error ? () => void bots.refetch() : threads.error ? () => void threads.refetch() : undefined
  const activeTab = lastTab.current
  const dialogs = <>
    {opened?.startsWith('templates') && <TemplatesDialog opened={opened} onClose={() => open()} onScratch={newBot} />}
    {opened?.startsWith('threads') && <ThreadsDialog botId={opened.split(':')[1]} title={threadsTitle(bots.data, opened.split(':')[1])} onClose={() => open()} />}
  </>
  if (phone) return <div className="group/shell relative flex h-dvh flex-col overflow-hidden bg-canvas pt-[calc(env(safe-area-inset-top)+var(--titlebar,0px))] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-left">
    <NetworkBanner />
    <div data-moves className="pushable relative flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', activeTab !== 'home' && 'hidden')}>
          <ErrorBoundary><Sidebar shortcuts={order} contacts={bots.data && contacts} retry={retryRoster} activeId={activeId} collapsed={false} onNew={newBot} onRefresh={() => Promise.all([bots.refetch(), threads.refetch()])} /></ErrorBoundary>
          {route.page === 'home' && bots.data && <Home first={contacts[0]} ready={!!threads.data || threads.isError} adding={route.adding} />}
        </div>
        {activeTab === 'inbox' && <ErrorBoundary page key="inbox"><Inbox kinds={ASK_KINDS} Body={OneAsk} /></ErrorBoundary>}
        {activeTab === 'work' && <ErrorBoundary page key="work"><PhoneWork /></ErrorBoundary>}
        {activeTab === 'settings' && <ErrorBoundary page key="settings">{settings}</ErrorBoundary>}
      </div>
      <PhoneTabs active={activeTab} />
    </div>
    {route.page === 'bot' && <ErrorBoundary page key={route.botId}><PhonePage key={route.botId} enter={!route.threadId}><BotView botId={route.botId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} /></PhonePage></ErrorBoundary>}
    {route.page === 'new-thread' && <ErrorBoundary page key="new-thread"><PhonePage enter>{lead ? <NewThread key={lead.id} lead={lead} /> : waiting}</PhonePage></ErrorBoundary>}
    {route.page === 'missing' && <Redirect to="/" />}
    {dialogs}
  </div>
  return <div data-collapsed={hidden || undefined} className="group/shell relative flex h-dvh overflow-hidden bg-sidebar pt-[calc(env(safe-area-inset-top)+var(--titlebar,0px))] pb-[env(safe-area-inset-bottom)] text-left">
    <NetworkBanner />
    <Tooltip side={hidden ? 'right' : 'bottom'} label={hidden ? 'Show sidebar ⌘\\' : 'Hide sidebar ⌘\\'}>
      <Button size="icon" variant="ghost" aria-label={hidden ? 'Show sidebar' : 'Hide sidebar'} aria-expanded={!hidden}
        onClick={(event) => toggleSidebar(event.detail > 0)}
        className={cn('sidebar-toggle absolute top-[calc(env(safe-area-inset-top)+var(--titlebar,0px)+16px)] z-30', hidden ? 'left-6' : 'left-4')}>
        <I icon={SidebarLeftIcon} size={18} />
      </Button>
    </Tooltip>
    <ErrorBoundary><Sidebar shortcuts={order} contacts={bots.data && contacts} retry={retryRoster} activeId={activeId} collapsed={hidden} onNew={newBot} onRefresh={() => Promise.all([bots.refetch(), threads.refetch()])} /></ErrorBoundary>
    <div className="shell-content relative flex min-w-0 flex-1 overflow-hidden min-[641px]:my-3 min-[641px]:mr-3 min-[641px]:rounded-xl min-[641px]:border min-[641px]:border-hair desktop:m-0 desktop:-mt-(--titlebar) desktop:rounded-none desktop:border-0 desktop:border-l">
    <ErrorBoundary page key={activeId ?? route.page}>
      {route.page === 'bot' && <BotView key={route.botId} botId={route.botId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} />}
      {route.page === 'home' && bots.data && <Home first={contacts[0]} ready={!!threads.data || threads.isError} adding={route.adding} />}
      {route.page === 'inbox' && <Inbox kinds={ASK_KINDS} Body={OneAsk} />}
      {route.page === 'work' && <WorkBoard />}
      {route.page === 'new-thread' && (lead ? <NewThread key={lead.id} lead={lead} /> : waiting)}
      {route.page === 'missing' && <Redirect to="/" />}
    </ErrorBoundary>
    </div>
    {dialogs}
  </div>
}

function threadsTitle(bots: { id: string; name: string }[] | undefined, botId: string | undefined) {
  const bot = bots?.find((each) => each.id === botId)
  return bot ? `${bot.name}\u2019s threads` : 'Threads'
}

function chatKey(owner: string, botId: string) {
  return `openhut.chat:${BASE}:${owner}:${botId}`
}

function Home({ first, ready, adding }: { first: Contact | undefined; ready: boolean; adding: boolean }) {
  const phone = useMedia(PHONE)
  const behind = routeOf(usePath()).page !== 'home'
  if (first && behind) return null
  if (first && phone) return adding ? <NewBotDialog onClose={() => navigate('/')} modelSteps={NewBotSteps} /> : null
  if (first && adding) return <Redirect to={botPath({ botId: first.agent.id, dialog: 'new' })} />
  if (first) return ready ? <Redirect to={first.href} /> : null
  return <section className="relative flex min-w-0 flex-1 flex-col bg-canvas">
    <PhoneTop />
    <EmptyState mood="asleep" line="No bots yet" className="m-auto" action={<Button variant="link" onClick={() => open('templates')}>Start from a template</Button>} />
    {adding && <NewBotDialog onClose={() => navigate('/')} modelSteps={NewBotSteps} />}
  </section>
}

function PhoneTop() {
  return <span className="absolute top-3 left-4 hidden items-center gap-1.5 phone:flex">
    <Button variant="float" size="icon" round href="/settings/general" aria-label="Settings"><I icon={Settings02Icon} size={20} /></Button>
  </span>
}

const COLLAPSED_KEY = 'openhut.sidebar.collapsed'

function savedCollapsed() {
  try { return localStorage.getItem(COLLAPSED_KEY) === '1' } catch { return false }
}

function saveCollapsed(collapsed: boolean) {
  try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0') } catch { return }
}

function WaitingForLead({ phone, error, retry }: { phone: boolean; error?: string; retry: () => void }) {
  const back = usePhoneBack()
  return <section className="flex min-w-0 flex-1 flex-col bg-canvas">
    {phone && <PhoneHeader back label="New thread" title="New thread" onClose={back} />}
    {error ? <div className="m-auto"><ErrorNote message={error} /><Button variant="secondary" onClick={retry}>Try again</Button></div> : <SceneLoading />}
  </section>
}
