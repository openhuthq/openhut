import { flushSync } from 'react-dom'
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useResizable } from '@/components/resize-handle'
import { cn } from '@/lib/utils'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { AgentPanel, Overview, OverviewHead, Slide, SpacePanel } from '@/app/routes/agent-panel'
import { useThread } from '@/features/threads/api/threads'
import { shownTitle } from '@/features/threads/sidebar'
import { ErrorNote } from '@/components/error-note'
import { ErrorBoundary } from '@/components/error-boundary'
import { useQueryClient } from '@tanstack/react-query'
import { AGENT_DIALOGS, agentPath, goneAgentPath, threadRoute, type AgentDialog } from '@/config/paths'
import { ArtifactDock, NotesMarkdown } from '@/features/artifacts/artifact-pane'
import { TaskCards } from '@/features/tasks/components'
import { useTasks } from '@/features/tasks/api'
import { useLast, usePresence } from '@/lib/motion'
import { ArtifactCardLink } from '@/features/artifacts/artifact-card'
import { useAgent, useAgents } from '@/lib/queries/agents'
import { BrowserCard, BrowserDialog } from '@/features/agents/components/browser'
import { ChannelDialog } from '@/features/agents/channels/channels'
import { CustomizeDialog } from '@/features/agents/components/customize'
import { NewAgentDialog } from '@/features/agents/components/new-agent'
import { NewAgentSteps } from '@/features/models/models-settings'
import { AgentActions, DoesDialog, SyncFace } from '@/features/agents/components/panel'
import { RoutinesDialog } from '@/features/routines/routines-dialog'
import { ToolPermissionsDialog } from '@/features/connections/components/tool-permissions'
import { WebhooksDialog } from '@/features/webhooks/webhooks-dialog'
import { Chat, NewChat } from '@/features/threads/components/chat'
import { ChatMarkdown, ChatParts, type AskSlots } from '@/features/threads/components/messages'
import { AskCards, PendingAsks } from '@/features/asks/card'
import { ASK_KINDS } from '@/app/asks'
import { RequestError } from '@/lib/api-client'
import { AGENTS_KEY } from '@/lib/query-keys'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, useSearch } from '@/lib/router'
import { fromOtherPage } from '@/app/layout/phone-page'
import { SetupDialog } from '@/features/agents/components/setup-dialog'
import { AddAppDialog } from '@/features/connections/components/add-app'
import { ForAgent } from '@/features/connections/for-agent'

const ASKS: AskSlots = {
  Cards: (props) => <AskCards kinds={ASK_KINDS} {...props} />,
  Pending: (props) => <PendingAsks kinds={ASK_KINDS} {...props} />,
}

const LAST_THREAD = new Map<string, string>()

export function AgentView({ agentId, threadId: routeThread, artifactId, dialog, detail }: { agentId: string; threadId?: string; artifactId?: string; dialog: AgentDialog | undefined; detail: string | undefined }) {
  if (!dialog && routeThread) LAST_THREAD.set(agentId, routeThread)
  if (!dialog && !routeThread) LAST_THREAD.delete(agentId)
  const threadId = routeThread ?? (dialog ? LAST_THREAD.get(agentId) : undefined)
  const fetched = useAgent(agentId)
  const agent = { ...fetched, data: useLast(fetched.data) }
  const agents = useAgents()
  const client = useQueryClient()
  const gone = agent.error instanceof RequestError && agent.error.status === 404
  useEffect(() => { if (gone) void client.invalidateQueries({ queryKey: AGENTS_KEY, exact: true }) }, [gone, client])
  const away = gone && agents.data && !agents.isFetching ? goneAgentPath({ agentId, listed: agents.data.map((each) => each.id) }) : undefined
  const { refetch } = agent
  const moved = gone && !!agents.data && !agents.isFetching && !away
  useEffect(() => { if (moved) void refetch() }, [moved, agents.dataUpdatedAt, refetch])
  const phone = useMedia(PHONE)
  const search = useSearch()
  const starting = !routeThread && !phone && new URLSearchParams(search).has('new')
  const [opened = '', linkedDetail] = (useOpen() ?? '').split(':')
  const linked = AGENT_DIALOGS.find((each) => each === opened)
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  const [enlarged, setEnlarged] = useState(false)
  useEffect(() => setEnlarged(false), [artifactId])
  const leave = () => navigate(threadRoute({ agentId, threadId: threadId ?? agentId }), true)
  const artifactPane = usePresence(!!artifactId)
  const shownArtifact = useLast(artifactId)
  const tasks = useTasks({ agentId, live: false })
  const [browsing, setBrowsing] = useState(false)
  const [tabs, setTabs] = useState<string[]>([])
  const [tab, setTab] = useState('')
  const panel = tabs.length > 0
  const [wide, setWide] = useState(false)
  const [docked, setDock] = useState(() => localStorage.getItem(DOCKED) !== '0')
  const setDocked = (open: boolean) => {
    localStorage.setItem(DOCKED, open ? '1' : '0')
    setDock(open)
  }
  const panelPane = usePresence(panel)
  const panelBox = useRef<HTMLDivElement>(null)
  const dockBox = useRef<HTMLElement>(null)
  const dockPane = usePresence(docked && !panel)
  const shownTabs = useLast(tabs.length ? tabs : null) ?? []
  const openTab = (key: string) => {
    setTabs((open) => open.includes(key) ? open : [...open, key])
    setTab(key)
  }
  const closeTab = (key: string) => {
    const left = tabs.filter((each) => each !== key)
    setTabs(left)
    if (tab === key && left.length) setTab(left[left.length - 1])
    if (!left.length) setWide(false)
  }
  const show = (id: string) => {
    if (phone) return openTask(id)
    openTab(`task:${id}`)
  }
  const showRef = useRef(show)
  showRef.current = show
  const parts = useMemo(() => ({ Artifact: ArtifactCardLink, Task: ({ data }: { data: unknown }) => <TaskCards data={data} onOpen={(id) => showRef.current(id)} /> }), [])
  const shown = useThread({ agentId, threadId: threadId ?? agentId }).data
  const space = shown?.origin?.space ? shown : undefined
  const togglePanel = () => {
    setTabs(panel ? [] : ['space'])
    setWide(false)
  }
  useEffect(() => { if (browsing) setTabs((open) => !open.length || open.includes('computer') ? open : [...open, 'computer']) }, [browsing])
  if (away) return <Redirect to={away} />
  if (!agent.data) return <section className="grid flex-1 place-items-center bg-canvas">{!gone && <ErrorNote message={agent.error?.message} />}</section>
  const dialogs = dialog || !linked ? <Dialogs agent={agent.data} dialog={dialog} detail={detail} /> : <Dialogs agent={agent.data} dialog={linked} detail={linkedDetail} onClose={() => open()} />
  const hasBrowser = !phone && agent.data.browser && agent.data.canEdit
  const overview = <Overview agent={agent.data} threadId={starting ? 'new' : threadId ?? agent.data.id} tasks={tasks.data} browsing={browsing} preview={hasBrowser && !panel ? <BrowserCard agent={agent.data} docked bare open onClose={() => undefined} onBrowsing={() => undefined} /> : undefined} onTask={show} onBrowser={hasBrowser ? () => openTab('computer') : undefined} />
  const head = space ? { open: panel, onToggle: togglePanel, title: shownTitle(space.title) } : { open: !panel && docked, onToggle: () => setDocked(!docked), label: `${agent.data.name} overview`, overview: panel ? overview : undefined }
  const actions = phone ? <AgentActions agent={agent.data} /> : undefined
  return <>
    <SyncFace agent={agent.data} />
    <NotesMarkdown value={ChatMarkdown}><ChatParts value={parts}><div ref={setRow} className="relative flex min-w-0 flex-1">
    <div hidden={(!!artifactId && enlarged) || (panel && wide)} className="group/chat relative flex min-w-0 flex-1">
      {starting ? <NewChat key={agentId} agent={agent.data} tools={actions} panel={phone ? undefined : head} /> : <ErrorBoundary key={threadId}><Chat agent={agent.data} threadId={threadId ?? agent.data.id} asks={ASKS} actions={actions}
        onTitle={phone ? () => navigate(agentPath({ agentId, dialog: 'setup' })) : undefined} panel={phone ? undefined : head} /></ErrorBoundary>}
    </div>
    {!phone && !(artifactId && enlarged) && <>
      {panelPane.mounted && !(panelPane.closing && docked) && <Slide closing={panelPane.closing} from={docked ? dockBox.current?.getBoundingClientRect().width ?? DOCK_WIDTH : undefined} className={wide ? 'min-w-0 flex-1' : undefined}><div ref={panelBox} className="flex min-w-0 flex-1">
      {space ? <SpacePanel thread={space} /> : <AgentPanel agent={agent.data} tasks={tasks.data}
        tabs={shownTabs} tab={tab} wide={wide} onWide={() => animate(() => setWide(!wide))} onTab={setTab} onCloseTab={closeTab}
        computer={hasBrowser && dialog !== 'browser' ? <BrowserCard agent={agent.data} docked bare open={tab === 'computer'} onClose={() => closeTab('computer')} onBrowsing={setBrowsing} /> : undefined} />}
      </div></Slide>}
      {dockPane.mounted && !(dockPane.closing && panel) && <Slide closing={dockPane.closing} from={panelPane.closing ? panelBox.current?.getBoundingClientRect().width : undefined}><Dock box={dockBox} label={`${agent.data.name} overview`}><OverviewHead agent={agent.data} onClose={() => setDocked(false)} /><div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-4">{overview}</div></Dock></Slide>}
    </>}
    {artifactPane.mounted && shownArtifact && <ArtifactDock key={shownArtifact} agent={agent.data} artifactId={shownArtifact} row={row} enlarged={enlarged} closing={artifactPane.closing} onEnlarge={setEnlarged} onClose={leave} />}
    </div></ChatParts></NotesMarkdown>
    {dialogs}
  </>
}

const DOCK_WIDTH = 400
const DOCKED = 'openhut.overviewDocked'

function Dock({ box, label, children }: { box: RefObject<HTMLElement | null>; label: string; children: ReactNode }) {
  const size = useResizable({ key: 'openhut.overviewWidth', label: 'Resize overview', min: 320, max: 640, room: 800, edge: 'left' })
  return <aside ref={box} aria-label={label} style={size.style} className={cn('relative flex shrink-0 flex-col border-l border-hair bg-canvas', size.sized ? 'w-(--resized) max-w-[640px]' : 'w-[400px]')}>{size.handle}{children}</aside>
}

function Dialogs({ agent, dialog, detail, onClose }: { agent: Agent; dialog: AgentDialog | undefined; detail: string | undefined; onClose?: () => void }) {
  const close = onClose ?? (() => fromOtherPage() ? history.back() : navigate(threadRoute({ agentId: agent.id, threadId: LAST_THREAD.get(agent.id) ?? agent.id })))
  switch (dialog) {
    case 'setup': return <SetupDialog agent={agent} tab={detail} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'new': return <NewAgentDialog onClose={close} modelSteps={NewAgentSteps} />
    case 'does': return <DoesDialog agent={agent} onClose={close} />
    case 'customize': return agent.canEdit ? <CustomizeDialog agent={agent} draft={detail === 'draft'} onClose={close} /> : null
    case 'memory':
    case 'routines': return <RoutinesDialog agent={agent} open={detail} onClose={close} />
    case 'skills': return <SetupDialog agent={agent} tab={dialog} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'slack':
    case 'telegram':
    case 'discord': return <ChannelDialog agent={agent} kind={dialog} onClose={close} />
    case 'apps': return detail ? <ToolPermissionsDialog agent={agent} connectionId={detail} onClose={close} /> : null
    case 'activity':
    case 'keys': return <SetupDialog agent={agent} tab={dialog} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'webhooks': return <WebhooksDialog agent={agent} onClose={close} />
    case 'browser': return agent.browser && agent.canEdit ? <BrowserDialog agent={agent} onClose={close} /> : null
    default: return null
  }
}

function SetupChild({ agent }: { agent: Agent }) {
  const [name = '', detail] = (useOpen() ?? '').split(':')
  const back = () => open()
  if (name === 'add-app') return <ForAgent.Provider value={agent.id}><AddAppDialog onClose={back} /></ForAgent.Provider>
  const dialog = AGENT_DIALOGS.find((each) => each === name && each !== 'setup')
  return dialog ? <Dialogs agent={agent} dialog={dialog} detail={detail} onClose={back} /> : null
}

function animate(change: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  document.startViewTransition(() => flushSync(change))
}

function openTask(id: string) {
  navigate(`/tasks/${encodeURIComponent(id)}`)
}

