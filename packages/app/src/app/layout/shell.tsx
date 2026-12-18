import { useEffect, useRef, useState } from 'react'
import { I, ICON_BUTTON } from '@/components/kit'
import { Settings02Icon, SidebarLeftIcon } from '@hugeicons/core-free-icons'
import { Tooltip } from '@/components/ui/tooltip'
import { PhonePage } from '@/app/layout/phone-page'
import { registerPush, shown } from '@/lib/native'
import { routeOf, type Route } from '@/app/routes'
import { BASE } from '@/lib/base'
import { useOwner } from '@/lib/queries/people'
import { useQueryClient } from '@tanstack/react-query'
import { THREADS_KEY, LISTED_THREADS_KEY, WORK_KEY } from '@/lib/query-keys'
import { agentPath, threadRoute } from '@/config/paths'
import { useAgents, useShareLocalFaces } from '@/lib/queries/agents'
import { AgentView } from '@/app/routes/agent'
import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { Sidebar, type Contact } from '@/app/layout/sidebar'
import { useThreads } from '@/features/threads/api/threads'
import { sidebarOrder } from '@/app/layout/sidebar-order'
import { memberOf } from '@/lib/places'
import { byCreation, previewOf } from '@/features/agents/progress'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, usePath, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
import { usePushReady } from '@/lib/queries/setup'
import { ErrorBoundary, lazyView } from '@/components/error-boundary'
import { ASK_KINDS } from '@/app/asks'
import { OneAsk } from '@/features/asks/card'

const NewAgentDialog = lazyView(() => import('@/features/agents/components/new-agent').then((module) => module.NewAgentDialog))
const NewAgentSteps = lazyView(() => import('@/features/models/models-settings').then((module) => module.NewAgentSteps))
const TemplatesDialog = lazyView(() => import('@/features/templates/templates-dialog').then((module) => module.TemplatesDialog))
const Inbox = lazyView(() => import('@/features/inbox/inbox').then((module) => module.Inbox))
const WorkBoard = lazyView(() => import('@/features/work/board').then((module) => module.WorkBoard))
const PhoneWork = lazyView(() => import('@/features/work/phone').then((module) => module.PhoneWork))
const NewThread = lazyView(() => import('@/features/threads/components/new-thread').then((module) => module.NewThread))
const ThreadsDialog = lazyView(() => import('@/features/threads/components/threads-dialog').then((module) => module.ThreadsDialog))

export type ShellRoute = Extract<Route, { page: 'home' } | { page: 'agent' } | { page: 'inbox' } | { page: 'work' } | { page: 'new-thread' } | { page: 'missing' }>

export function Shell({ route }: { route: ShellRoute }) {
  const agents = useAgents()
  useShareLocalFaces(agents.data)
  const ready = !!agents.data || agents.isError
  useEffect(() => { if (ready) return shown() }, [ready])
  const push = usePushReady()
  useEffect(() => { if (ready && push) void registerPush() }, [ready, push])
  const threads = useThreads()
  const owner = useOwner()
  const client = useQueryClient()
  const wake = threads.data?.reduce((next, thread) => thread.snoozedUntil ? Math.min(next, Date.parse(thread.snoozedUntil)) : next, Infinity)
  useEffect(() => {
    if (!wake || !Number.isFinite(wake)) return
    const timer = setTimeout(() => {
      void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
      void client.invalidateQueries({ queryKey: LISTED_THREADS_KEY })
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
  const order = useRef<string[]>([])
  const activeId = route.page === 'agent' ? route.agentId : undefined
  const threadId = route.page === 'agent' ? route.threadId : undefined
  const remember = route.page === 'agent' && !route.dialog && !new URLSearchParams(search).has('new')
  useEffect(() => {
    if (!owner || !activeId || !remember) return
    const key = chatKey(owner, activeId)
    try {
      if (!threadId) localStorage.removeItem(key)
      else if (threads.data?.some((thread) => thread.id === threadId && thread.agentId === activeId && !thread.readOnly && !thread.snoozedUntil && !thread.archived)) localStorage.setItem(key, threadId)
    } catch {}
  }, [owner, activeId, remember, threadId, threads.data])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return
      if (event.key === '\\') { event.preventDefault(); setCollapsed((on) => !on) }
      const nth = /^[1-9]$/.test(event.key) ? order.current[Number(event.key) - 1] : undefined
      if (nth) { event.preventDefault(); navigate(nth) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const created: Contact[] = byCreation((agents.data ?? []).map((agent) => {
    const main = threads.data?.find((thread) => thread.id === agent.id)
    const list = threads.data?.filter((thread) => !thread.archived && !thread.snoozedUntil && memberOf({ thread, agentId: agent.id })) ?? []
    let last: string | null = null
    try { last = localStorage.getItem(chatKey(owner, agent.id)) } catch {}
    const current = list.find((thread) => thread.agentId === agent.id && thread.id === last && !thread.readOnly) ?? main
    const href = threadRoute({ agentId: agent.id, threadId: current?.id ?? agent.id })
    return { agent, main, href, threads: list, preview: previewOf({ agent, threads: current ? [current] : [] }).text }
  }))
  const contacts = sidebarOrder(created)
  const newAgent = () => navigate(activeId ? agentPath({ agentId: activeId, dialog: 'new' }) : '/new')
  order.current = contacts.map(({ href }) => href)
  const asked = new URLSearchParams(search).get('agent')
  const lead = contacts.find(({ agent }) => agent.id === asked)?.agent ?? contacts[0]?.agent
  return <div data-collapsed={hidden || undefined} className="group/shell relative flex h-dvh overflow-hidden bg-sidebar pt-[calc(env(safe-area-inset-top)+var(--titlebar,0px))] phone:bg-canvas phone:pl-[env(safe-area-inset-left)] phone:pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] text-left">
    {!phone && <Tooltip label={hidden ? 'Show sidebar ⌘\\' : 'Hide sidebar ⌘\\'}><Button type="button" variant="bare" aria-label={hidden ? 'Show sidebar' : 'Hide sidebar'} aria-expanded={!hidden} onClick={() => setCollapsed((on) => !on)} className={cn(ICON_BUTTON, 'absolute top-[calc(env(safe-area-inset-top)+var(--titlebar,0px)+12px)] left-3 z-30')}><I icon={SidebarLeftIcon} size={18} /></Button></Tooltip>}
    <ErrorBoundary><Sidebar shortcuts={order} contacts={threads.isPending ? undefined : agents.data && contacts} activeId={activeId} collapsed={hidden} onNew={newAgent} /></ErrorBoundary>
    <div className="relative flex min-w-0 flex-1 overflow-hidden phone:contents min-[641px]:my-3 min-[641px]:mr-3 min-[641px]:rounded-xl min-[641px]:border min-[641px]:border-hair desktop:m-0 desktop:-mt-(--titlebar) desktop:rounded-none desktop:border-0 desktop:border-l">
    <ErrorBoundary page key={activeId ?? route.page}>
      {route.page === 'agent' && (phone
        ? <PhonePage key={route.agentId}><AgentView agentId={route.agentId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} /></PhonePage>
        : <AgentView key={route.agentId} agentId={route.agentId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} />)}
      {route.page === 'home' && agents.data && <Home first={contacts[0]} ready={!!threads.data || threads.isError} adding={route.adding} />}
      {route.page === 'inbox' && (phone ? <PhonePage><Inbox kinds={ASK_KINDS} Body={OneAsk} /></PhonePage> : <Inbox kinds={ASK_KINDS} Body={OneAsk} />)}
      {route.page === 'work' && !phone && <WorkBoard />}
      {route.page === 'work' && phone && <PhonePage><PhoneWork /></PhonePage>}
      {route.page === 'new-thread' && lead && (phone ? <PhonePage><NewThread key={lead.id} lead={lead} /></PhonePage> : <NewThread key={lead.id} lead={lead} />)}
      {route.page === 'missing' && <Redirect to="/" />}
    </ErrorBoundary>
    </div>
    {opened?.startsWith('templates') && <TemplatesDialog opened={opened} onClose={() => open()} onScratch={newAgent} />}
    {opened?.startsWith('threads') && <ThreadsDialog agentId={opened.split(':')[1]} title={threadsTitle(agents.data, opened.split(':')[1])} onClose={() => open()} />}
  </div>
}

function threadsTitle(agents: { id: string; name: string }[] | undefined, agentId: string | undefined) {
  const agent = agents?.find((each) => each.id === agentId)
  return agent ? `${agent.name}\u2019s threads` : 'Threads'
}

function chatKey(owner: string, agentId: string) {
  return `openhut.chat:${BASE}:${owner}:${agentId}`
}

function Home({ first, ready, adding }: { first: Contact | undefined; ready: boolean; adding: boolean }) {
  const phone = useMedia(PHONE)
  const behind = routeOf(usePath()).page !== 'home'
  if (first && behind) return null
  if (first && phone) return adding ? <NewAgentDialog onClose={() => navigate('/')} modelSteps={NewAgentSteps} /> : null
  if (first && adding) return <Redirect to={agentPath({ agentId: first.agent.id, dialog: 'new' })} />
  if (first) return ready ? <Redirect to={first.href} /> : null
  return <section className="relative flex min-w-0 flex-1 flex-col bg-canvas">
    <PhoneTop />
    <EmptyState mood="asleep" line="No agents yet" className="m-auto" action={<Button type="button" variant="link" onClick={() => open('templates')}>Start from a template</Button>} />
    {adding && <NewAgentDialog onClose={() => navigate('/')} modelSteps={NewAgentSteps} />}
  </section>
}

function PhoneTop() {
  return <span className="absolute top-3 left-4 hidden items-center gap-1.5 phone:flex">
    <a href="/settings/general" aria-label="Settings" className={cn(ICON_BUTTON, 'float grid size-10 rounded-full bg-card text-ink')}><I icon={Settings02Icon} size={20} /></a>
  </span>
}

const COLLAPSED_KEY = 'openhut.sidebar.collapsed'

function savedCollapsed() {
  try { return localStorage.getItem(COLLAPSED_KEY) === '1' } catch { return false }
}

function saveCollapsed(collapsed: boolean) {
  try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0') } catch { return }
}
