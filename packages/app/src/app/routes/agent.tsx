import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useResizable } from '@/components/resize-handle'
import { cn } from '@/lib/utils'
import { Settings02Icon } from '@hugeicons/core-free-icons'
import { HOVER, I, ICON_BUTTON } from '@/components/kit'
import { Tooltip } from '@/components/ui/tooltip'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Overview, OverviewSkeleton, SpacePanel } from '@/app/routes/agent-panel'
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
  const [docked, setDocked] = useState(true)
  const showRef = useRef(openTask)
  const parts = useMemo(() => ({ Artifact: ArtifactCardLink, Task: ({ data }: { data: unknown }) => <TaskCards data={data} onOpen={(id) => showRef.current(id)} /> }), [])
  const shown = useThread({ agentId, threadId: threadId ?? agentId }).data
  const space = shown?.origin?.space ? shown : undefined
  if (away) return <Redirect to={away} />
  if (!agent.data) return <div className="flex min-w-0 flex-1">
    <section className="grid flex-1 place-items-center bg-canvas">{!gone && <ErrorNote message={agent.error?.message} />}</section>
    {!phone && !agent.error && !gone && <Dock open label="Overview"><OverviewSkeleton /></Dock>}
  </div>
  const dialogs = dialog || !linked ? <Dialogs agent={agent.data} dialog={dialog} detail={detail} /> : <Dialogs agent={agent.data} dialog={linked} detail={linkedDetail} onClose={() => open()} />
  const hasBrowser = !phone && agent.data.browser && agent.data.canEdit
  const head = { title: space ? shownTitle(space.title) : undefined, open: docked, onToggle: () => setDocked(!docked) }
  const actions = phone ? <AgentActions agent={agent.data} /> : space ? undefined : <Tooltip label="Settings"><a href={agentPath({ agentId, dialog: 'setup', detail: 'general' })} aria-label={`Settings for ${agent.data.name}`} className={cn(ICON_BUTTON, 'grid size-9 place-items-center rounded-full text-mute hover:text-ink', HOVER)}><I icon={Settings02Icon} size={17} /></a></Tooltip>
  return <>
    <SyncFace agent={agent.data} />
    <NotesMarkdown value={ChatMarkdown}><ChatParts value={parts}><div ref={setRow} className="relative flex min-w-0 flex-1">
    <div hidden={!!artifactId && enlarged} className="group/chat relative flex min-w-0 flex-1">
      {starting ? <NewChat key={agentId} agent={agent.data} tools={actions} panel={phone ? undefined : head} /> : <ErrorBoundary key={threadId}><Chat agent={agent.data} threadId={threadId ?? agent.data.id} asks={ASKS} actions={actions}
        onTitle={phone ? () => navigate(agentPath({ agentId, dialog: 'setup' })) : undefined} panel={phone ? undefined : head} /></ErrorBoundary>}
    </div>
    {!phone && !(artifactId && enlarged) && <Dock open={docked} label={space ? shownTitle(space.title) : `${agent.data.name} overview`}>
      {space ? <SpacePanel thread={space} /> : <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 pt-[18px] pb-4">
        {tasks.isPending ? <OverviewSkeleton bare /> : <Overview agent={agent.data} threadId={starting ? 'new' : threadId ?? agent.data.id} tasks={tasks.data} browsing={browsing}
          preview={hasBrowser ? <BrowserCard agent={agent.data} docked bare open onClose={() => undefined} onBrowsing={setBrowsing} /> : undefined}
          onBrowser={hasBrowser ? () => navigate(agentPath({ agentId, dialog: 'browser' })) : undefined} />}
      </div>}
    </Dock>}
    {artifactPane.mounted && shownArtifact && <ArtifactDock key={shownArtifact} agent={agent.data} artifactId={shownArtifact} row={row} enlarged={enlarged} closing={artifactPane.closing} onEnlarge={setEnlarged} onClose={leave} />}
    </div></ChatParts></NotesMarkdown>
    {dialogs}
  </>
}

function Dock({ open, label, children }: { open: boolean; label: string; children: ReactNode }) {
  const size = useResizable({ key: 'openhut.overviewWidth', label: 'Resize overview', min: 260, max: 540, room: 800, edge: 'left' })
  const width = size.sized ? 'w-(--resized) max-w-[540px]' : 'w-[300px]'
  return <div inert={!open} style={size.style} className={cn('flex shrink-0 overflow-hidden', !size.dragging && 'transition-[width] duration-300 ease-out', open ? width : 'w-0')}>
    <aside aria-label={label} className={cn('relative flex shrink-0 flex-col border-l border-hair bg-canvas', width)}>{size.handle}{children}</aside>
  </div>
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

function openTask(id: string) {
  navigate(`/tasks/${encodeURIComponent(id)}`)
}

