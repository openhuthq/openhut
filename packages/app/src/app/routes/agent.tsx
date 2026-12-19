import { focusNextComposer, usePhoneBack } from '@/lib/layout'
import { PhoneHeader } from '@/components/push-list'
import { stepOf } from '@/lib/models'
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { ComputerIcon, File01Icon, GridTableIcon, Message01Icon, PencilEdit02Icon, Settings02Icon } from '@hugeicons/core-free-icons'
import { HOVER, I, ICON_BUTTON, PaneHead } from '@/components/kit'
import { Tooltip } from '@/components/ui/tooltip'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { COMPUTER_PANE, ComputerDot, ComputerPane, HeadIcon, NeedsBadge, ThreadsCard, useAgentThreads } from '@/app/routes/agent-panel'
import { ErrorNote } from '@/components/error-note'
import { ErrorBoundary, lazyView } from '@/components/error-boundary'
import { ComputerView, ComputerWatch, ScreenDot, type ScreenState } from '@/features/computer/computer'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { AGENT_DIALOGS, agentPath, artifactPath, goneAgentPath, THREAD_PREFIX, threadRoute, type AgentDialog } from '@/config/paths'
import { ArtifactDock, NotesMarkdown, SplitTabs, type PaneProps, type SplitTab } from '@/features/artifacts/artifact-pane'
import { FILE_PREFIX, FilePane } from '@/features/threads/components/file-pane'
import { TABLE_PREFIX, TablePane } from '@/features/threads/components/table-pane'
import { CoderMark } from '@/components/coder-mark'
import { useLast, usePresence } from '@/lib/motion'
import { ArtifactCardLink, ArtifactName } from '@/features/artifacts/artifact-card'
import { useAgent, useAgents } from '@/lib/queries/agents'
import { ChannelDialog } from '@/features/agents/channels/channels'
import { DoesDialog, SyncFace } from '@/features/agents/components/panel'
import { Chat, NewChat, ThreadPane } from '@/features/threads/components/chat'
import { useTracked } from '@/features/threads/components/tracked-threads'
import { threadQuery } from '@/features/threads/api/threads'
import { tabMark } from '@/features/threads/rows'
import { shownTitle } from '@/features/threads/sidebar'
import { Face } from '@/components/agent-face'
import { ChatMarkdown, ChatParts } from '@/features/threads/components/messages'
import { ASKS } from '@/app/ask-slots'
import { RequestError } from '@/lib/api-client'
import { AGENTS_KEY } from '@/lib/query-keys'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, useSearch } from '@/lib/router'
import { fromOtherPage } from '@/app/layout/phone-page'
import { ForAgent } from '@/features/connections/for-agent'

const CustomizeDialog = lazyView(() => import('@/features/agents/components/customize').then((module) => module.CustomizeDialog))
const NewAgentDialog = lazyView(() => import('@/features/agents/components/new-agent').then((module) => module.NewAgentDialog))
const NewAgentSteps = lazyView(() => import('@/features/models/models-settings').then((module) => module.NewAgentSteps))
const RoutinesDialog = lazyView(() => import('@/features/routines/routines-dialog').then((module) => module.RoutinesDialog))
const ToolPermissionsDialog = lazyView(() => import('@/features/connections/components/tool-permissions').then((module) => module.ToolPermissionsDialog))
const WebhooksDialog = lazyView(() => import('@/features/webhooks/webhooks-dialog').then((module) => module.WebhooksDialog))
const SetupDialog = lazyView(() => import('@/features/agents/components/setup-dialog').then((module) => module.SetupDialog))
const AddAppDialog = lazyView(() => import('@/features/connections/components/add-app').then((module) => module.AddAppDialog))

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
  const last = useLast(fetched.data)
  // A list placeholder or a previous agent cannot grant access to private data.
  const agent = { ...fetched, data: last?.id !== agentId ? undefined
    : fetched.isPlaceholderData || !fetched.isSuccess ? { ...last, canEdit: false } : last }
  const agents = useAgents()
  const client = useQueryClient()
  const gone = agent.error instanceof RequestError && agent.error.status === 404
  useEffect(() => { if (gone) void client.invalidateQueries({ queryKey: AGENTS_KEY, exact: true }) }, [gone, client])
  const away = gone && agents.data && !agents.isFetching ? goneAgentPath({ agentId, listed: agents.data.map((each) => each.id) }) : undefined
  const { refetch } = agent
  const moved = gone && !!agents.data && !agents.isFetching && !away
  useEffect(() => { if (moved) void refetch() }, [moved, agents.dataUpdatedAt, refetch])
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const search = useSearch()
  const starting = !routeThread && new URLSearchParams(search).has('new')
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
  const [threadsPref, setThreadsPref] = useStoredFlag({ key: 'openhut.threadsOpen', fallback: false })
  const [threadsInSplit, setThreadsInSplit] = useState(false)
  useEffect(() => { if (viewing) setThreadsInSplit(false) }, [viewing])
  const threadsOpen = viewing ? threadsInSplit : threadsPref
  const toggleThreads = () => viewing ? setThreadsInSplit(!threadsInSplit) : setThreadsPref(!threadsPref)
  const threadsButton = useRef<HTMLButtonElement>(null)
  const closeThreads = () => {
    toggleThreads()
    threadsButton.current?.focus({ preventScroll: true })
  }
  const opener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (phone || !row) return
    if (viewing) {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && row.contains(active) ? active : null
    } else if (artifactPane.closing) {
      const target = opener.current?.isConnected ? opener.current : row.querySelector('textarea')
      target?.focus({ preventScroll: true })
      opener.current = null
    }
  }, [phone, row, viewing, artifactPane.closing])
  const [tabs, setTabs] = useState<string[]>([])
  const activeTab = useRef<HTMLButtonElement>(null)
  // Switching pane types remounts the tab strip, including the focused button.
  const focusTab = () => requestAnimationFrame(() => {
    if (document.activeElement === document.body) activeTab.current?.focus({ preventScroll: true })
  })
  const closeSplit = () => { setTabs([]); leave() }
  // An empty area of the preview can leave focus on the document body.
  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing) return
    if (event.target !== document.body && !(event.target instanceof Node && row?.contains(event.target))) return
    if (document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-popup-open]')) return
    if (enlarged) { setEnlarged(false); focusTab() }
    else if (threadsOpen) closeThreads()
    else if (viewing) closeSplit()
    else return
    event.preventDefault()
  })
  useEffect(() => {
    if (phone || !row || (!viewing && !threadsOpen)) return
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [phone, row, viewing, threadsOpen])
  useEffect(() => setTabs([]), [agentId])
  useEffect(() => { if (artifactId) setTabs((list) => list.includes(artifactId) ? list : [...list, artifactId]) }, [artifactId])
  const openTabs = artifactId && !tabs.includes(artifactId) ? [...tabs, artifactId] : tabs
  const computerTab = artifactId === COMPUTER_PANE
  const threads = useAgentThreads(agentId)
  const delegated = useTracked({ parentId: threadId ?? agentId, enabled: true })
  const threadTabs = openTabs.filter((id) => id.startsWith(THREAD_PREFIX)).map((id) => id.slice(THREAD_PREFIX.length).split('/'))
  const tabThreads = useQueries({ queries: threadTabs.map(([leadId, id]) => threadQuery({ agentId: leadId, threadId: id })) })
  const parts = useMemo(() => ({ Artifact: ArtifactCardLink, ArtifactName }), [])
  if (away) return <Redirect to={away} />
  if (!agent.data) return <div className="flex min-w-0 flex-1 phone:flex-col">
    {phone && <PhoneHeader back label="Agent" title="Agent" onClose={back} />}
    <section className="grid flex-1 place-items-center bg-canvas">{!gone && <ErrorNote message={agent.error?.message} />}</section>
  </div>
  const dialogs = dialog || !linked ? <Dialogs agent={agent.data} dialog={dialog} detail={detail} /> : <Dialogs agent={agent.data} dialog={linked} detail={linkedDetail} onClose={() => open()} />
  const hasBrowser = agent.data.browser && agent.data.canEdit
  const pick = (id: string) => navigate(artifactPath({ agentId, threadId: threadId ?? agentId, artifactId: id }))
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
  const data = agent.data
  const watched = data.browser && data.canEdit
  const paneOf = (id: string) => {
    if (id === COMPUTER_PANE) return (props: PaneProps) => watched
      ? <ComputerView agent={data} control={!!hasBrowser} sheet={props.sheet} onState={setScreenState} onBrowsing={setBrowsing}>{({ screen, headerActions, actions, full }) => <ComputerPane preview={screen} headerActions={headerActions} actions={actions} sheet={props.sheet} bare={full} enlarged={props.enlarged} tabs={props.tabs} onEnlarge={props.onEnlarge} onClose={props.onClose} />}</ComputerView>
      : <ComputerPane sheet={props.sheet} enlarged={props.enlarged} tabs={props.tabs} onEnlarge={props.onEnlarge} onClose={props.onClose} />
    if (id.startsWith(FILE_PREFIX)) return (props: PaneProps) => <FilePane key={id} agentId={agentId} agentName={data.name} asleep={data.asleep} threadId={threadId ?? agentId} path={id.slice(FILE_PREFIX.length)} {...props} />
    if (id.startsWith(TABLE_PREFIX)) return (props: PaneProps) => <TablePane key={id} id={id.slice(TABLE_PREFIX.length)} {...props} />
    if (id.startsWith(THREAD_PREFIX)) {
      const [leadId, tracked] = id.slice(THREAD_PREFIX.length).split('/')
      const lead = agents.data?.find((each) => each.id === leadId)
      if (!lead) return (props: PaneProps) => <div className="flex min-w-0 flex-1 flex-col">
        {phone ? <PhoneHeader title="Thread" label="Thread" onClose={props.onClose} /> : <PaneHead {...props} title="Thread" />}
        {!agents.isPending && <p className="px-4">This thread is unavailable.</p>}
      </div>
      return (props: PaneProps) => <ThreadPane key={id} agent={lead} threadId={tracked} asks={ASKS} {...props} />
    }
    return undefined
  }
  const tabOf = (id: string): SplitTab => {
    if (id === COMPUTER_PANE) return { id, icon: <I icon={ComputerIcon} size={14} />, label: `${data.name}’s computer`, badge: watched && <ScreenDot state={screenState} /> }
    if (id.startsWith(FILE_PREFIX)) return { id, icon: <I icon={File01Icon} size={14} />, label: id.slice(FILE_PREFIX.length).split('/').at(-1) }
    if (id.startsWith(TABLE_PREFIX)) return { id, icon: <I icon={GridTableIcon} size={14} />, label: 'Table' }
    if (id.startsWith(THREAD_PREFIX)) {
      const [leadId, tracked] = id.slice(THREAD_PREFIX.length).split('/')
      const run = delegated?.find((each) => each.id === tracked)
      const thread = tabThreads[threadTabs.findIndex((each) => each[1] === tracked)]?.data
      const lead = agents.data?.find((each) => each.id === leadId)
      const mark = tabMark({ said: thread?.messages, ran: run?.to, lead: leadId, viewer: agentId })
      const icon = { thread: <I icon={Message01Icon} size={14} />, face: lead && <Face agent={lead} size={14} snug label={lead.name} />, claude: <CoderMark coder="claude" size={14} />, codex: <CoderMark coder="codex" size={14} />, gemini: <CoderMark coder="gemini" size={14} /> }[mark]
      return { id, icon, label: run?.title ?? (thread ? shownTitle(thread.title) : 'Thread') }
    }
    return { id }
  }
  const tabBar = shownArtifact && <SplitTabs tabs={openTabs.map(tabOf)} active={shownArtifact} activeTab={activeTab}
    onPick={(id) => { pick(id); focusTab() }}
    onClose={(id) => { closeTab(id); if (openTabs.length > 1) focusTab() }} />
  const head = { open: threadsOpen, onToggle: toggleThreads }
  const settings = <Tooltip label="Settings"><a href={agentPath({ agentId, dialog: 'setup', detail: 'general' })} aria-label={`Settings for ${agent.data.name}`} className={cn(ICON_BUTTON, 'grid size-9 place-items-center rounded-full text-mute hover:text-ink', HOVER)}><I icon={Settings02Icon} size={17} /></a></Tooltip>
  const chat = (id: string) => <ErrorBoundary key={id}><Chat agent={data} threadId={id} asks={ASKS} actions={actions}
    onTitle={phone ? () => navigate(agentPath({ agentId, dialog: 'setup' })) : undefined} panel={phone ? undefined : head} /></ErrorBoundary>
  const actions = <>
    {!starting && <HeadIcon icon={PencilEdit02Icon} label="New chat" active={false} onClick={() => {
      focusNextComposer()
      navigate(`${agentPath({ agentId })}?new`)
    }} />}
    <HeadIcon ref={threadsButton} icon={Message01Icon} label="Threads" active={!phone && threadsOpen} onClick={phone ? () => open(`threads:${agentId}`) : toggleThreads} badge={<NeedsBadge count={threads.needs} />} />
    <HeadIcon icon={ComputerIcon} label="Computer" active={!phone && computerOpen} onClick={toggleComputer} badge={<ComputerDot agent={agent.data} browsing={browsing} />} />
    {!phone && settings}
  </>
  return <>
    <SyncFace agent={agent.data} />
    <NotesMarkdown value={ChatMarkdown}><ChatParts value={parts}><div ref={setRow} data-threads={!phone && threadsOpen && !viewing ? '' : undefined} className="relative flex min-w-0 flex-1">
    <div hidden={!!artifactId && enlarged} className="group/chat relative flex min-w-0 flex-1">
      {starting ? <NewChat key={agentId} agent={agent.data} tools={actions} panel={phone ? undefined : head} /> : chat(threadId ?? agentId)}
      {!phone && threadsOpen && <ThreadsCard agent={agent.data} threadId={starting ? 'new' : threadId ?? agent.data.id} onClose={closeThreads} />}
    </div>
    {artifactPane.mounted && shownArtifact && <ArtifactDock agent={agent.data} artifactId={shownArtifact} row={row} enlarged={enlarged} closing={artifactPane.closing} tabs={tabBar} onEnlarge={setEnlarged} onClose={closeSplit}
      pane={paneOf(shownArtifact)} />}
    {hasBrowser && !computerTab && <ComputerWatch agentId={data.id} onBrowsing={setBrowsing} />}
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
    case 'routines': return <RoutinesDialog agent={agent} open={detail} onClose={close} />
    case 'memory': return <SetupDialog agent={agent} tab="memory" onClose={close} />
    case 'skills': return <SetupDialog agent={agent} tab="skills" onClose={close} skill={{
      id: detail,
      select: (id) => onClose ? open(id ? `skills:${id}` : 'skills') : navigate(agentPath({ agentId: agent.id, dialog, detail: id }), true),
    }} />
    case 'slack':
    case 'telegram':
    case 'discord': return <ChannelDialog agent={agent} kind={dialog} onClose={close} />
    case 'apps': return detail ? <ToolPermissionsDialog agent={agent} connectionId={detail} onClose={close} /> : null
    case 'activity':
    case 'keys': return <SetupDialog agent={agent} tab={dialog} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'webhooks': return <WebhooksDialog agent={agent} selected={detail} onClose={close} />
    case 'computer': return <Redirect to={artifactPath({ agentId: agent.id, threadId, artifactId: COMPUTER_PANE })} />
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
