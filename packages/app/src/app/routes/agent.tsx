import { stepOf } from '@/lib/models'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { ComputerIcon, File01Icon, Message01Icon, Settings02Icon } from '@hugeicons/core-free-icons'
import { HOVER, I, ICON_BUTTON } from '@/components/kit'
import { Tooltip } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { COMPUTER_PANE, ComputerDot, ComputerPane, HeadIcon, NeedsBadge, ThreadsCard, useAgentThreads } from '@/app/routes/agent-panel'
import { ErrorNote } from '@/components/error-note'
import { ErrorBoundary, lazyView } from '@/components/error-boundary'
import { ComputerCard, ScreenDot, type ScreenState } from '@/features/computer/computer'
import { useQueryClient } from '@tanstack/react-query'
import { AGENT_DIALOGS, agentPath, artifactPath, goneAgentPath, threadRoute, type AgentDialog } from '@/config/paths'
import { ArtifactDock, NotesMarkdown, SplitTabs, type PaneProps, type SplitTab } from '@/features/artifacts/artifact-pane'
import { FILE_PREFIX, FilePane } from '@/features/threads/components/file-pane'
import { useLast, usePresence } from '@/lib/motion'
import { ArtifactCardLink } from '@/features/artifacts/artifact-card'
import { useAgent, useAgents } from '@/lib/queries/agents'
import { ChannelDialog } from '@/features/agents/channels/channels'
import { DoesDialog, SyncFace } from '@/features/agents/components/panel'
import { Chat, NewChat } from '@/features/threads/components/chat'
import { ChatMarkdown, ChatParts, type AskSlots } from '@/features/threads/components/messages'
import { AskCards, PendingAsks } from '@/features/asks/card'
import { ASK_KINDS } from '@/app/asks'
import { RequestError } from '@/lib/api-client'
import { AGENTS_KEY } from '@/lib/query-keys'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, useSearch } from '@/lib/router'
import { fromOtherPage } from '@/app/layout/phone-page'
import { ForAgent } from '@/features/connections/for-agent'

const ComputerDialog = lazyView(() => import('@/features/computer/computer').then((module) => module.ComputerDialog))
const CustomizeDialog = lazyView(() => import('@/features/agents/components/customize').then((module) => module.CustomizeDialog))
const NewAgentDialog = lazyView(() => import('@/features/agents/components/new-agent').then((module) => module.NewAgentDialog))
const NewAgentSteps = lazyView(() => import('@/features/models/models-settings').then((module) => module.NewAgentSteps))
const RoutinesDialog = lazyView(() => import('@/features/routines/routines-dialog').then((module) => module.RoutinesDialog))
const ToolPermissionsDialog = lazyView(() => import('@/features/connections/components/tool-permissions').then((module) => module.ToolPermissionsDialog))
const WebhooksDialog = lazyView(() => import('@/features/webhooks/webhooks-dialog').then((module) => module.WebhooksDialog))
const SetupDialog = lazyView(() => import('@/features/agents/components/setup-dialog').then((module) => module.SetupDialog))
const AddAppDialog = lazyView(() => import('@/features/connections/components/add-app').then((module) => module.AddAppDialog))

const ASKS: AskSlots = {
  Cards: (props) => <AskCards kinds={ASK_KINDS} {...props} />,
  Pending: (props) => <PendingAsks kinds={ASK_KINDS} {...props} />,
}

const LAST_THREAD = new Map<string, string>()
const LAST_ARTIFACT = new Map<string, string>()

export function AgentView({ agentId, threadId: routeThread, artifactId: routeArtifact, dialog, detail }: { agentId: string; threadId?: string; artifactId?: string; dialog: AgentDialog | undefined; detail: string | undefined }) {
  if (!dialog && routeThread) LAST_THREAD.set(agentId, routeThread)
  if (!dialog && !routeThread) LAST_THREAD.delete(agentId)
  if (!dialog && routeArtifact) LAST_ARTIFACT.set(agentId, routeArtifact)
  if (!dialog && !routeArtifact) LAST_ARTIFACT.delete(agentId)
  const threadId = routeThread ?? (dialog ? LAST_THREAD.get(agentId) : undefined)
  // A dialog's URL has no artifact, so the open one is remembered and the right pane stays put.
  const artifactId = routeArtifact ?? (dialog ? LAST_ARTIFACT.get(agentId) : undefined)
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
  const [browsing, setBrowsing] = useState(false)
  const [screenState, setScreenState] = useState<ScreenState>('load')
  const viewing = !!artifactId
  const [threadsPref, setThreadsPref] = useStoredFlag({ key: 'openhut.threadsOpen', fallback: true })
  const [threadsInSplit, setThreadsInSplit] = useState(false)
  useEffect(() => { if (viewing) setThreadsInSplit(false) }, [viewing])
  const threadsOpen = viewing ? threadsInSplit : threadsPref
  const toggleThreads = () => viewing ? setThreadsInSplit(!threadsInSplit) : setThreadsPref(!threadsPref)
  const [tabs, setTabs] = useState<string[]>([])
  useEffect(() => setTabs([]), [agentId])
  useEffect(() => { if (artifactId) setTabs((list) => list.includes(artifactId) ? list : [...list, artifactId]) }, [artifactId])
  const openTabs = artifactId && !tabs.includes(artifactId) ? [...tabs, artifactId] : tabs
  const computerTab = artifactId === COMPUTER_PANE
  const threads = useAgentThreads(agentId)
  const parts = useMemo(() => ({ Artifact: ArtifactCardLink }), [])
  if (away) return <Redirect to={away} />
  if (!agent.data) return <div className="flex min-w-0 flex-1">
    <section className="grid flex-1 place-items-center bg-canvas">{!gone && <ErrorNote message={agent.error?.message} />}</section>
  </div>
  const dialogs = dialog || !linked ? <Dialogs agent={agent.data} dialog={dialog} detail={detail} /> : <Dialogs agent={agent.data} dialog={linked} detail={linkedDetail} onClose={() => open()} />
  const hasBrowser = !phone && agent.data.browser && agent.data.canEdit
  const pick = (id: string) => navigate(artifactPath({ agentId, threadId: threadId ?? agentId, artifactId: id }))
  const closeSplit = () => { setTabs([]); leave() }
  const closeTab = (id: string) => {
    const left = openTabs.filter((each) => each !== id)
    setTabs(left)
    if (id !== artifactId) return
    const next = left[Math.min(openTabs.indexOf(id), left.length - 1)]
    if (next) pick(next)
    else leave()
  }
  const computerOpen = viewing && openTabs.includes(COMPUTER_PANE)
  const toggleComputer = () => computerOpen ? closeTab(COMPUTER_PANE) : pick(COMPUTER_PANE)
  const takeOver = () => navigate(agentPath({ agentId, dialog: 'computer' }))
  const data = agent.data
  const preview = data.browser && data.canEdit ? <ComputerCard agent={data} open onState={setScreenState} onBrowsing={setBrowsing} /> : undefined
  const paneOf = (id: string) => {
    if (id === COMPUTER_PANE) return (props: PaneProps) => <ComputerPane preview={preview} actions={hasBrowser && screenState === 'live' && <Button type="button" size="sm" variant="secondary" onClick={takeOver}>Take over</Button>} sheet={props.sheet} enlarged={props.enlarged} tabs={props.tabs} onEnlarge={props.onEnlarge} onClose={props.onClose} />
    if (id.startsWith(FILE_PREFIX)) return (props: PaneProps) => <FilePane key={id} agentId={agentId} threadId={threadId ?? agentId} path={id.slice(FILE_PREFIX.length)} {...props} />
    return undefined
  }
  const tabOf = (id: string): SplitTab => {
    if (id === COMPUTER_PANE) return { id, icon: <I icon={ComputerIcon} size={14} />, label: `${data.name}’s computer`, badge: preview && <ScreenDot state={screenState} /> }
    if (id.startsWith(FILE_PREFIX)) return { id, icon: <I icon={File01Icon} size={14} />, label: id.slice(FILE_PREFIX.length).split('/').at(-1) }
    return { id }
  }
  const tabBar = shownArtifact && <SplitTabs tabs={openTabs.map(tabOf)} active={shownArtifact} onPick={pick} onClose={closeTab} />
  const head = { open: threadsOpen, onToggle: toggleThreads }
  const settings = <Tooltip label="Settings"><a href={agentPath({ agentId, dialog: 'setup', detail: 'general' })} aria-label={`Settings for ${agent.data.name}`} className={cn(ICON_BUTTON, 'grid size-9 place-items-center rounded-full text-mute hover:text-ink', HOVER)}><I icon={Settings02Icon} size={17} /></a></Tooltip>
  const actions = <>
    <HeadIcon icon={Message01Icon} label="Threads" active={!phone && threadsOpen} onClick={phone ? () => open(`threads:${agentId}`) : toggleThreads} badge={<NeedsBadge count={threads.needs} />} />
    <HeadIcon icon={ComputerIcon} label="Computer" active={!phone && computerOpen} onClick={toggleComputer} badge={<ComputerDot agent={agent.data} browsing={browsing} />} />
    {!phone && settings}
  </>
  return <>
    <SyncFace agent={agent.data} />
    <NotesMarkdown value={ChatMarkdown}><ChatParts value={parts}><div ref={setRow} data-threads={!phone && threadsOpen && !viewing ? '' : undefined} className="relative flex min-w-0 flex-1">
    <div hidden={!!artifactId && enlarged} className="group/chat relative flex min-w-0 flex-1">
      {starting ? <NewChat key={agentId} agent={agent.data} tools={actions} panel={phone ? undefined : head} /> : <ErrorBoundary key={threadId}><Chat agent={agent.data} threadId={threadId ?? agent.data.id} asks={ASKS} actions={actions}
        onTitle={phone ? () => navigate(agentPath({ agentId, dialog: 'setup' })) : undefined} panel={phone ? undefined : head} /></ErrorBoundary>}
      {!phone && threadsOpen && <ThreadsCard agent={agent.data} threadId={starting ? 'new' : threadId ?? agent.data.id} onClose={toggleThreads} />}
    </div>
    {artifactPane.mounted && shownArtifact && <ArtifactDock agent={agent.data} artifactId={shownArtifact} row={row} enlarged={enlarged} closing={artifactPane.closing} tabs={tabBar} onEnlarge={setEnlarged} onClose={closeSplit}
      pane={paneOf(shownArtifact)} />}
    {hasBrowser && !computerTab && <span hidden><ComputerCard agent={data} open={false} onBrowsing={setBrowsing} /></span>}
    </div></ChatParts></NotesMarkdown>
    {dialogs}
  </>
}

function Dialogs({ agent, dialog, detail, onClose }: { agent: Agent; dialog: AgentDialog | undefined; detail: string | undefined; onClose?: () => void }) {
  const threadId = LAST_THREAD.get(agent.id) ?? agent.id
  const artifactId = LAST_ARTIFACT.get(agent.id)
  const close = onClose ?? (() => fromOtherPage() ? history.back() : navigate(artifactId ? artifactPath({ agentId: agent.id, threadId, artifactId }) : threadRoute({ agentId: agent.id, threadId })))
  switch (dialog) {
    case 'setup': return <SetupDialog agent={agent} tab={detail} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'new': return <NewAgentDialog onClose={close} modelSteps={NewAgentSteps} />
    case 'does': return <DoesDialog agent={agent} tab={detail === 'soul' ? 'soul' : 'instructions'} onClose={close} />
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
    case 'computer': return agent.browser && agent.canEdit ? <ComputerDialog agent={agent} onClose={close} /> : null
    default: return null
  }
}

function SetupChild({ agent }: { agent: Agent }) {
  const [name = '', detail] = (useOpen() ?? '').split(':')
  const back = () => open()
  const step = stepOf(name)
  if (step) return <NewAgentSteps step={step} signing={step === 'claude'} prepare={false} onSigned={back} />
  if (name === 'add-app') return <ForAgent.Provider value={agent.id}><AddAppDialog onClose={back} /></ForAgent.Provider>
  const dialog = AGENT_DIALOGS.find((each) => each === name && each !== 'setup')
  return dialog ? <Dialogs agent={agent} dialog={dialog} detail={detail} onClose={back} /> : null
}

function useStoredFlag({ key, fallback }: { key: string; fallback: boolean }): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    try { return { '1': true, '0': false }[localStorage.getItem(key) ?? ''] ?? fallback } catch { return fallback }
  })
  const set = (next: boolean) => {
    setValue(next)
    try { localStorage.setItem(key, next ? '1' : '0') } catch { return }
  }
  return [value, set]
}
