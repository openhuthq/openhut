import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckListIcon, Globe02Icon, InformationCircleIcon, MessageMultiple01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { GLASS, I, ICON_BUTTON, TINY_ICON } from '@/components/kit'
import { Tooltip } from '@/components/ui/tooltip'
import { PanelThreads, FloatingThreads } from '@/features/threads/components/thread-list'
import { cn } from '@/lib/utils'
import { ErrorNote } from '@/components/error-note'
import { ErrorBoundary } from '@/components/error-boundary'
import { useQueryClient } from '@tanstack/react-query'
import { AGENT_DIALOGS, agentPath, goneAgentPath, threadRoute, type AgentDialog } from '@/config/paths'
import { ArtifactDock, NotesMarkdown, SplitDock } from '@/features/artifacts/artifact-pane'
import { TaskCards, TaskPane, TasksList } from '@/features/tasks/components'
import { useTasks } from '@/features/tasks/api'
import { moveTasks, needsYou, stepOrder, type TasksMove } from '@/features/tasks/model'
import { FloatingCard } from '@/components/floating-card'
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
import { NotifyDialog, PlacePicker } from '@/features/agents/components/notify'
import { ThreadsDialog } from '@/features/threads/components/threads-dialog'
import { Chat } from '@/features/threads/components/chat'
import { ChatMarkdown, ChatParts, type AskSlots } from '@/features/threads/components/messages'
import { AskCards, PendingAsks } from '@/features/asks/card'
import { ASK_KINDS } from '@/app/asks'
import { RequestError } from '@/lib/api-client'
import { AGENTS_KEY } from '@/lib/query-keys'
import { PHONE, useMedia } from '@/lib/media'
import { navigate, open, Redirect, useOpen, useSearch } from '@/lib/router'
import { SetupDialog } from '@/features/agents/components/setup-dialog'
import { AddAppDialog } from '@/features/connections/components/add-app'

const ASKS: AskSlots = {
  Cards: (props) => <AskCards kinds={ASK_KINDS} {...props} />,
  Pending: (props) => <PendingAsks kinds={ASK_KINDS} {...props} />,
}

export function AgentView({ agentId, threadId, artifactId, dialog, detail }: { agentId: string; threadId?: string; artifactId?: string; dialog: AgentDialog | undefined; detail: string | undefined }) {
  const agent = useAgent(agentId)
  const agents = useAgents()
  const client = useQueryClient()
  const gone = agent.error instanceof RequestError && agent.error.status === 404
  useEffect(() => { if (gone) void client.invalidateQueries({ queryKey: AGENTS_KEY, exact: true }) }, [gone, client])
  const away = gone && agents.data && !agents.isFetching ? goneAgentPath({ agentId, listed: agents.data.map((each) => each.id) }) : undefined
  const { refetch } = agent
  const moved = gone && !!agents.data && !agents.isFetching && !away
  useEffect(() => { if (moved) void refetch() }, [moved, agents.dataUpdatedAt, refetch])
  const phone = useMedia(PHONE)
  const [opened = '', linkedDetail] = (useOpen() ?? '').split(':')
  const linked = AGENT_DIALOGS.find((each) => each === opened)
  const [picked, setSide] = useState(savedSide)
  useEffect(() => saveSide(picked), [picked])
  const side: Side = artifactId ? 'artifact' : picked
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  const [enlarged, setEnlarged] = useState(false)
  useEffect(() => setEnlarged(false), [artifactId])
  const leave = () => navigate(threadRoute({ agentId, threadId: threadId ?? agentId }), true)
  const taskId = new URLSearchParams(useSearch()).get('task')
  const shownTask = useLast(taskId)
  const taskPane = usePresence(!!taskId && !artifactId)
  const artifactPane = usePresence(!!artifactId)
  const shownArtifact = useLast(artifactId)
  const tasks = useTasks({ agentId, live: side === 'tasks' || !!taskId })
  const go = (move: TasksMove) => {
    const next = moveTasks({ view: { popup: side === 'tasks', task: taskId }, move })
    if (next.popup && artifactId) leave()
    if (next.popup !== (side === 'tasks')) setSide(next.popup ? 'tasks' : null)
    if (next.task !== taskId) navigate(`${threadRoute({ agentId, threadId: threadId ?? agentId })}${next.task ? `?${new URLSearchParams({ task: next.task })}` : ''}`, true)
  }
  const goRef = useRef(go)
  goRef.current = go
  const parts = useMemo(() => ({ Artifact: ArtifactCardLink, Task: ({ data }: { data: unknown }) => <TaskCards data={data} onOpen={(id) => goRef.current({ type: 'open', id })} /> }), [])
  const [details, setDetails] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  useEffect(() => { if (browsing) setSide((open) => open ?? 'browser') }, [browsing])
  const flip = (card: Side) => {
    if (artifactId) leave()
    setSide(side === card ? null : card)
  }
  if (away) return <Redirect to={away} />
  if (!agent.data) return <section className="grid flex-1 place-items-center bg-card">{!gone && <ErrorNote message={agent.error?.message} />}</section>
  const threadsToggle = <Tooltip label="Threads"><Button type="button" variant="bare" data-threads-toggle aria-label="Threads" aria-pressed={!phone && side === 'threads'} onClick={() => phone ? setDetails(true) : flip('threads')} className={cn(TINY_ICON, 'aria-pressed:bg-picked')}><I icon={MessageMultiple01Icon} size={16} /></Button></Tooltip>
  const dialogs = dialog || !linked ? <Dialogs agent={agent.data} dialog={dialog} detail={detail} /> : <Dialogs agent={agent.data} dialog={linked} detail={linkedDetail} onClose={() => open()} />
  const hasBrowser = !phone && agent.data.browser && agent.data.canEdit
  const browserToggle = hasBrowser && <Tooltip label="Browser"><Button type="button" variant="bare" aria-label="Browser" aria-pressed={side === 'browser'} onClick={() => flip('browser')} className={cn(TINY_ICON, 'relative aria-pressed:bg-picked')}><I icon={Globe02Icon} size={16} />{browsing && <i aria-label="Live" className="absolute top-[5px] right-[5px] size-1.5 rounded-full bg-pass shadow-[0_0_0_2px_var(--card)]" />}</Button></Tooltip>
  const needs = needsYou(tasks.data ?? [])
  const tasksToggle = !phone && <Tooltip label={needs ? `Tasks · ${needs} needs you` : 'Tasks'}><Button type="button" variant="bare" aria-label="Tasks" aria-pressed={!phone && side === 'tasks'} onClick={() => go({ type: 'icon' })} className={cn(TINY_ICON, 'relative aria-pressed:bg-picked')}><I icon={CheckListIcon} size={16} />
    {needs > 0 && <i aria-label="Needs you" className="absolute top-[5px] right-[5px] size-1.5 rounded-full bg-fail shadow-[0_0_0_2px_var(--card)]" />}</Button></Tooltip>
  const actions = <AgentActions agent={agent.data} threads={<>{browserToggle}{tasksToggle}{threadsToggle}</>} />
  return <>
    <SyncFace agent={agent.data} />
    <NotesMarkdown value={ChatMarkdown}><ChatParts value={parts}><div ref={setRow} className="relative flex min-w-0 flex-1">
    <div hidden={!!artifactId && enlarged} className="group/chat relative flex min-w-0 flex-1" data-threads={!phone && (side === 'threads' || side === 'browser' || side === 'tasks') ? '' : undefined}>
      <ErrorBoundary key={threadId}><Chat agent={agent.data} threadId={threadId ?? agent.data.id} asks={ASKS} actions={actions}
        tools={phone && <Button type="button" variant="bare" className={ICON_BUTTON} aria-label="Details" title="Details" onClick={() => setDetails(true)}><I icon={InformationCircleIcon} size={20} /></Button>}
        onTitle={phone ? () => setDetails(true) : undefined} /></ErrorBoundary>
      {!phone && side === 'tasks' && <FloatingCard label="Tasks" onClose={() => go({ type: 'closePopup' })}><TasksList agent={agent.data} tasks={tasks.data} error={tasks.error?.message} onOpen={(id) => go({ type: 'open', id })} onClose={() => go({ type: 'closePopup' })} /></FloatingCard>}
      {!phone && side === 'threads' && <FloatingThreads agent={agent.data} threadId={threadId} onClose={() => setSide(null)} />}
      {hasBrowser && dialog !== 'browser' && <BrowserCard agent={agent.data} open={side === 'browser'} onClose={() => setSide(null)} onBrowsing={setBrowsing} />}
    </div>
    {taskPane.mounted && shownTask && <SplitDock row={row} label="Task" closing={taskPane.closing} onClose={() => go({ type: 'closeTask' })}>{() =>
      <TaskPane agent={agent.data} taskId={shownTask} order={stepOrder(tasks.data ?? [])} onStep={(id) => go({ type: 'open', id })} onList={() => go({ type: 'crumb' })} onClose={() => go({ type: 'closeTask' })} />}</SplitDock>}
    {artifactPane.mounted && shownArtifact && <ArtifactDock key={shownArtifact} agent={agent.data} artifactId={shownArtifact} row={row} enlarged={enlarged} closing={artifactPane.closing} onEnlarge={setEnlarged} onClose={leave} />}
    </div></ChatParts></NotesMarkdown>
    {phone && details && <Dialog size="window" label={agent.data.name} className="phone:bg-sidebar" onClose={() => setDetails(false)}>
      <div className={cn('flex flex-1 flex-col p-6', GLASS)}><PanelThreads agent={agent.data} threadId={threadId} /></div>
    </Dialog>}
    {dialogs}
  </>
}

function Dialogs({ agent, dialog, detail, onClose }: { agent: Agent; dialog: AgentDialog | undefined; detail: string | undefined; onClose?: () => void }) {
  const close = onClose ?? (() => navigate(agentPath({ agentId: agent.id })))
  switch (dialog) {
    case 'setup': return <SetupDialog agent={agent} tab={detail} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'new': return <NewAgentDialog onClose={close} modelSteps={NewAgentSteps} />
    case 'does': return <DoesDialog agent={agent} onClose={close} />
    case 'customize': return agent.canEdit ? <CustomizeDialog agent={agent} onClose={close} /> : null
    case 'memory':
    case 'routines': return <RoutinesDialog agent={agent} open={detail} onClose={close} />
    case 'skills': return <SetupDialog agent={agent} tab={dialog} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'slack':
    case 'whatsapp':
    case 'telegram':
    case 'discord': return <ChannelDialog agent={agent} kind={dialog} onClose={close} />
    case 'apps': return detail ? <ToolPermissionsDialog agent={agent} connectionId={detail} onClose={close} /> : null
    case 'activity':
    case 'keys': return <SetupDialog agent={agent} tab={dialog} onClose={close}><SetupChild agent={agent} /></SetupDialog>
    case 'webhooks': return <WebhooksDialog agent={agent} placePicker={(props) => <PlacePicker agentId={agent.id} none="Here in the web app" label="Runs in" className="w-[260px]" {...props} />} onClose={close} />
    case 'threads': return <ThreadsDialog agent={agent} onClose={close} />
    case 'notify': return agent.canEdit ? <NotifyDialog agent={agent} onClose={close} /> : null
    case 'browser': return agent.browser && agent.canEdit ? <BrowserDialog agent={agent} onClose={close} /> : null
    default: return null
  }
}

function SetupChild({ agent }: { agent: Agent }) {
  const [name = '', detail] = (useOpen() ?? '').split(':')
  const back = () => open()
  if (name === 'add-app') return <AddAppDialog onClose={back} />
  const dialog = AGENT_DIALOGS.find((each) => each === name && each !== 'setup')
  return dialog ? <Dialogs agent={agent} dialog={dialog} detail={detail} onClose={back} /> : null
}

type Side = 'threads' | 'browser' | 'tasks' | 'artifact' | null
const SIDE_KEY = 'openhut.side'

function savedSide(): Side {
  try { return localStorage.getItem(SIDE_KEY) === 'threads' ? 'threads' : null } catch { return null }
}

function saveSide(side: Side) {
  try { localStorage.setItem(SIDE_KEY, side ?? '') } catch { return }
}
