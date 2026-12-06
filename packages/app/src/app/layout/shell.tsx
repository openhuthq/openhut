import { useEffect, useRef, useState } from 'react'
import { I, ICON_BUTTON } from '@/components/kit'
import { Settings02Icon, SidebarLeftIcon } from '@hugeicons/core-free-icons'
import { Tooltip } from '@/components/ui/tooltip'
import { PhonePage } from '@/app/layout/phone-page'
import { shown } from '@/lib/native'
import { type Route } from '@/app/routes'
import { agentPath } from '@/config/paths'
import { useAgents, useShareLocalFaces } from '@/lib/queries/agents'
import { AgentView } from '@/app/routes/agent'
import { NewAgentDialog } from '@/features/agents/components/new-agent'
import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { NewAgentSteps } from '@/features/models/models-settings'
import { Sidebar, type Contact } from '@/app/layout/sidebar'
import { useThreads } from '@/features/threads/api/threads'
import { pinned } from '@/app/layout/sidebar-order'
import { memberOf } from '@/lib/places'
import { byCreation, previewOf } from '@/features/agents/progress'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, useSearch } from '@/lib/router'
import { TemplatesDialog } from '@/features/templates/templates-dialog'
import { cn } from '@/lib/utils'
import { ErrorBoundary } from '@/components/error-boundary'
import { ASK_KINDS } from '@/app/asks'
import { OneAsk } from '@/features/asks/card'
import { Inbox } from '@/features/inbox/inbox'
import { TaskPage, TasksBoard } from '@/features/tasks/board'
import { PhoneTask, PhoneTasks } from '@/features/tasks/phone'
import { NewThread } from '@/features/threads/components/new-thread'
import { ThreadsDialog } from '@/features/threads/components/threads-dialog'

export type ShellRoute = Extract<Route, { page: 'home' } | { page: 'agent' } | { page: 'inbox' } | { page: 'tasks' } | { page: 'new-thread' } | { page: 'missing' }>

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
  const activeId = route.page === 'agent' ? route.agentId : undefined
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
  const asked = new URLSearchParams(search).get('agent')
  const lead = contacts.find(({ agent }) => agent.id === asked)?.agent ?? contacts[0]?.agent
  const space = new URLSearchParams(search).has('space')
  return <div data-collapsed={hidden || undefined} className="group/shell relative flex h-dvh overflow-hidden bg-canvas pt-[env(safe-area-inset-top)] phone:bg-sidebar pb-[env(safe-area-inset-bottom)] text-left">
    {!phone && <Tooltip label={hidden ? 'Show sidebar ⌘\\' : 'Hide sidebar ⌘\\'}><Button type="button" variant="bare" aria-label={hidden ? 'Show sidebar' : 'Hide sidebar'} aria-expanded={!hidden} onClick={() => setCollapsed((on) => !on)} className={cn(ICON_BUTTON, 'absolute top-3 left-3 z-30')}><I icon={SidebarLeftIcon} size={18} /></Button></Tooltip>}
    <ErrorBoundary><Sidebar contacts={agents.data && contacts} activeId={threadId && threadId !== activeId ? undefined : activeId} collapsed={hidden} onNew={newAgent} /></ErrorBoundary>
    <ErrorBoundary page key={activeId ?? route.page}>
      {route.page === 'agent' && (phone
        ? <PhonePage key={route.agentId}><AgentView agentId={route.agentId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} /></PhonePage>
        : <AgentView key={route.agentId} agentId={route.agentId} threadId={route.threadId} artifactId={route.artifactId} dialog={route.dialog} detail={route.detail} />)}
      {route.page === 'home' && agents.data && <Home first={contacts[0]?.agent.id} adding={route.adding} />}
      {route.page === 'inbox' && (phone ? <PhonePage><Inbox kinds={ASK_KINDS} Body={OneAsk} /></PhonePage> : <Inbox kinds={ASK_KINDS} Body={OneAsk} />)}
      {route.page === 'tasks' && !phone && (route.taskId ? <TaskPage key={route.taskId} taskId={route.taskId} /> : <TasksBoard />)}
      {route.page === 'tasks' && phone && <PhonePage grouped><PhoneTasks /></PhonePage>}
      {route.page === 'tasks' && phone && route.taskId && <PhonePage key={route.taskId} to="/tasks" grouped><PhoneTask taskId={route.taskId} /></PhonePage>}
      {route.page === 'new-thread' && agents.data && (phone ? <PhonePage><NewThread key={space ? `space:${asked ?? ''}` : lead?.id} lead={space ? undefined : lead} with={space ? contacts.find(({ agent }) => agent.id === asked)?.agent : undefined} /></PhonePage> : <NewThread key={space ? `space:${asked ?? ''}` : lead?.id} lead={space ? undefined : lead} with={space ? contacts.find(({ agent }) => agent.id === asked)?.agent : undefined} />)}
      {route.page === 'missing' && <Redirect to="/" />}
    </ErrorBoundary>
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
    <EmptyState mood="asleep" line="No agents yet" className="m-auto" action={<Button type="button" variant="text" onClick={() => open('templates')}>Start from a template</Button>} />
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
