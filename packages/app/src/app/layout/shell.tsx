import { useEffect, useRef, useState } from 'react'
import { I, ICON_BUTTON } from '@/components/kit'
import { Settings02Icon, SidebarLeftIcon } from '@hugeicons/core-free-icons'
import { Tooltip } from '@/components/ui/tooltip'
import { PhonePage } from '@/app/layout/phone-page'
import { shown } from '@/lib/native'
import { type Route } from '@/app/routes'
import { agentPath, agentThreadsPath } from '@/config/paths'
import { useAgents, useShareLocalFaces } from '@/lib/queries/agents'
import { AgentView } from '@/app/routes/agent'
import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { shownOrder, Sidebar, type Contact } from '@/app/layout/sidebar'
import { AgentThreads } from '@/app/layout/agent-threads'
import { useThreads } from '@/features/threads/api/threads'
import { pinned } from '@/app/layout/sidebar-order'
import { memberOf } from '@/lib/places'
import { byCreation, previewOf } from '@/features/agents/progress'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, useSearch } from '@/lib/router'
import { cn } from '@/lib/utils'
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

export type ShellRoute = Extract<Route, { page: 'home' } | { page: 'agent' } | { page: 'agent-threads' } | { page: 'inbox' } | { page: 'work' } | { page: 'new-thread' } | { page: 'missing' }>

export function Shell({ route }: { route: ShellRoute }) {
  const agents = useAgents()
  useShareLocalFaces(agents.data)
  useEffect(() => { if (agents.data) shown() }, [agents.data])
  const threads = useThreads()
  const [collapsed, setCollapsed] = useState(savedCollapsed)
  useEffect(() => saveCollapsed(collapsed), [collapsed])
  const opened = useOpen()
  const search = useSearch()
  const phone = useMedia(PHONE)
  const hidden = collapsed && !phone
  const order = useRef<string[]>([])
  const activeId = route.page === 'agent' || route.page === 'agent-threads' ? route.agentId : undefined
  const threadId = route.page === 'agent' ? route.threadId : undefined
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return
      if (event.key === '\\') { event.preventDefault(); setCollapsed((on) => !on) }
      const nth = /^[1-9]$/.test(event.key) ? order.current[Number(event.key) - 1] : undefined
      if (nth) { event.preventDefault(); navigate(agentPath({ agentId: nth })) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const created: Contact[] = byCreation((agents.data ?? []).map((agent) => {
    const main = threads.data?.find((thread) => thread.id === agent.id)
    return { agent, main, threads: threads.data?.filter((thread) => memberOf({ thread, agentId: agent.id })) ?? [], preview: previewOf({ agent, threads: main ? [main] : [] }).text }
  }))
  const contacts = [...pinned(created), ...created.filter((contact) => !pinned(created).includes(contact))]
  const newAgent = () => navigate(activeId ? agentPath({ agentId: activeId, dialog: 'new' }) : '/new')
  order.current = contacts.map(({ agent }) => agent.id)
  const listed = Object.values(shownOrder(contacts)).flat().map(({ agent }) => agent.id)
  const asked = new URLSearchParams(search).get('agent')
  const current = threadId ?? (new URLSearchParams(search).has('new') ? 'new' : activeId)
  const lead = contacts.find(({ agent }) => agent.id === asked)?.agent ?? contacts[0]?.agent
  return <div data-collapsed={hidden || undefined} className="group/shell relative flex h-dvh overflow-hidden bg-sidebar pt-[env(safe-area-inset-top)] phone:bg-sidebar pb-[env(safe-area-inset-bottom)] text-left">
    {!phone && <Tooltip label={hidden ? 'Show all agents ⌘\\' : 'Hide sidebar ⌘\\'}><Button type="button" variant="bare" aria-label={hidden ? 'Show all agents' : 'Hide sidebar'} aria-expanded={!hidden} onClick={() => setCollapsed((on) => !on)} className={cn(ICON_BUTTON, 'absolute top-3 left-3 z-30')}><I icon={SidebarLeftIcon} size={18} /></Button></Tooltip>}
    <ErrorBoundary><Sidebar contacts={agents.data && contacts} activeId={threadId && threadId !== activeId ? undefined : activeId} collapsed={hidden} onNew={newAgent} onEnter={() => { if (!phone) setCollapsed(true) }} onExpand={() => setCollapsed(false)} /></ErrorBoundary>
    {hidden && route.page === 'agent' && <ErrorBoundary><AgentThreads key={route.agentId} agentId={route.agentId} current={current} order={listed} /></ErrorBoundary>}
    {phone && activeId && <PhonePage key={`threads:${activeId}`}><AgentThreads agentId={activeId} current={undefined} order={listed} phone /></PhonePage>}
    <div className="relative flex min-w-0 flex-1 overflow-hidden phone:contents min-[641px]:my-3 min-[641px]:mr-3 min-[641px]:rounded-xl min-[641px]:border min-[641px]:border-hair">
    <ErrorBoundary page key={activeId ?? route.page}>
      {route.page === 'agent' && (phone
        ? <PhonePage key={route.agentId} to={agentThreadsPath({ agentId: route.agentId })}><AgentView agentId={route.agentId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} /></PhonePage>
        : <AgentView key={route.agentId} agentId={route.agentId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} />)}
      {route.page === 'home' && agents.data && <Home first={contacts[0]?.agent.id} adding={route.adding} />}
      {route.page === 'inbox' && (phone ? <PhonePage><Inbox kinds={ASK_KINDS} Body={OneAsk} /></PhonePage> : <Inbox kinds={ASK_KINDS} Body={OneAsk} />)}
      {route.page === 'work' && !phone && <WorkBoard />}
      {route.page === 'work' && phone && <PhonePage grouped><PhoneWork /></PhonePage>}
      {route.page === 'new-thread' && lead && (phone ? <PhonePage><NewThread key={lead.id} lead={lead} /></PhonePage> : <NewThread key={lead.id} lead={lead} />)}
      {route.page === 'agent-threads' && !phone && <Redirect to={agentPath({ agentId: route.agentId })} />}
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

function Home({ first, adding }: { first: string | undefined; adding: boolean }) {
  const phone = useMedia(PHONE)
  if (first && phone) return adding ? <NewAgentDialog onClose={() => navigate('/')} modelSteps={NewAgentSteps} /> : null
  if (first && adding) return <Redirect to={agentPath({ agentId: first, dialog: 'new' })} />
  if (first) return <Redirect to={agentPath({ agentId: first })} />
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
