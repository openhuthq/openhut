import { Children, createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type ComponentType, type MouseEvent } from 'react'
import * as z from 'zod/mini'
import { artifactPath, threadRoute } from '@/config/paths'
import type { UIMessage } from 'ai'
import Markdown from 'react-markdown'
import { Streamdown, type StreamdownProps } from 'streamdown'
import remarkGfm from 'remark-gfm'
import type { SpecDataPart } from '@json-render/core'
import { useJsonRenderMessage } from '@json-render/react'
import { AlertCircleIcon, ArrowExpand01Icon, Clock01Icon, Copy01Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { advance, forget, stageOf, type Stage } from '@/lib/stage'
import { ChatCall, fileInHome, homePathsIn, ToolProgress, WAITING, Work, type ChatMessage, type TurnStatus } from '@openhut/common/threads/thread.ts'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { HIT_44, I } from '@/components/kit'
import { askerOf, senderOf, type Delivery } from '@/features/threads/rows'
import { Mention } from '@/features/threads/components/mention-layer'
import { useMe, usePeople } from '@/lib/queries/people'
import { personName, sizeOf } from '@/lib/format'
import { Face } from '@/components/agent-face'
import { Tooltip } from '@/components/ui/tooltip'
import { PersonFace } from '@/components/custom/person-face'
import { useAgents } from '@/lib/queries/agents'
import { agentPath } from '@/config/paths'
import { Addressed, withMentions } from '@/features/threads/members'
import { saveFile, threadPath, useFileSize, useHomeFiles, useThumb } from '@/features/threads/api/threads'
import { replyText } from '@openhut/common/threads/reply.ts'
import { Notified, placeName, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { doneText, WebhookSetup, WebhookSetupCard } from '@/features/threads/components/webhook-setup-card'
import { fileLines, fileNames, filesNamedIn, homeFile, linkHomeFiles, mediaTypeOf, playable, RASTER } from '@/features/threads/files'
import { AudioPlayer, VideoThumb } from '@/features/threads/components/player'
import { agentRowHeight, orbOf, splitLive, CUT_OFF, endedWork, errorParts, errorUnder, headingOf, legacyWork, stillFailing, withoutCards, withoutRetry } from '@/features/threads/steps'
import { RetryButton, StepLink, StopButton, Thoughts, WorkLine } from '@/features/threads/components/work'
import { Orb } from '@/components/orb'
import { MessageCard } from '@/features/threads/components/card'
import { bullets, media, settled } from '@/lib/markdown'
import { useMutation } from '@tanstack/react-query'
import { Feedback } from '@/components/feedback'
import { FILE_PREFIX, opensInPane } from '@/features/threads/components/file-pane'
import { useCopy } from '@/components/copy-button'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { withBase } from '@/lib/base'
import { CODER_LOOK, CODERS } from '@openhut/common/agents/agent.ts'
import { CoderMark } from '@/components/coder-mark'
import { StartedRun } from '@openhut/common/threads/delegation.ts'
import { RunCard } from '@/features/threads/components/run-card'
import { THREAD_PREFIX } from '@/config/paths'
import { Code, Md, OutLink, TaskBox, WideTable } from '@/components/markdown'
import { Quiet, SeenBy, Since, WorkStatus } from '@/features/threads/components/live'
import { CallText, webhookOf, WebhookMessage } from '@/features/threads/components/webhook-message'
import { callOf } from '@/lib/webhook-call'
import { CallCardMessage } from '@/components/call-card'
import { FileChip } from '@/features/threads/components/file-drop'
import { ZoomImage } from '@/features/threads/components/image-viewer'
import { keepTable, TABLE_PREFIX } from '@/features/threads/components/table-pane'
import { navigate } from '@/lib/router'
import { fitColumns } from '@/lib/table-fit'

const SYSTEM = 'flex min-w-0 items-center gap-1.5 text-[13px]/[18px] text-mute'

const Asked = z.object({ agentId: z.string(), threadId: z.string(), question: z.string() })
type Asked = z.infer<typeof Asked>

export type AgentMessage = UIMessage<unknown, { tool: ToolProgress; calls: ChatCall[]; work: Work; spec: SpecDataPart; asks: string[]; notified: Notified; 'webhook-setup': WebhookSetup; artifact: unknown; tasks: unknown; asked: Asked[]; runs: StartedRun[]; step: Record<string, never>; status: TurnStatus }>
type AgentPart = AgentMessage['parts'][number]
const ThoughtMeta = z.object({ openhut: z.object({ ms: z.number() }) })

export const ChatFiles = createContext({ agentId: '', threadId: '', asleep: false })


export type AskSlots = { Cards: ComponentType<{ agent: Agent; ids: string[] }>; Pending: ComponentType<{ agent: Agent; threadId: string; shown: Set<string> }> }

export const ChatAsks = createContext<AskSlots>({ Cards: () => null, Pending: () => null })

export const ChatParts = createContext<{ Artifact: ComponentType<{ agentId: string; threadId: string; data: unknown }>; ArtifactName: ComponentType<{ id: string; href: string; fallback: ReactNode }> }>({ Artifact: () => null, ArtifactName: () => null })

// A link to one of this app's artifacts (…/agents/<agent>/a/art_…): it shows as the artifact's card.
const ARTIFACT_LINK = /\/agents\/[\w-]+\/a\/(art_[a-z0-9]+)/
export const linkedArtifacts = (text: string): string[] => [...new Set([...text.matchAll(new RegExp(ARTIFACT_LINK, 'g'))].map((match) => match[1]!))]

function NotifiedRow({ notified }: { notified: Notified[number] }) {
  return <span className={cn(SYSTEM, 'self-center')} title={notified.text}>Posted in <PlaceIcon platform={notified.place.platform} size={14} /><span className="font-medium text-body">{placeName(notified.place)}</span></span>
}

export function Day({ iso }: { iso: string }) {
  const date = new Date(iso)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000)
  const label = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' })
  return <div className="flex items-center gap-3 text-xs text-mute-2"><span className="h-px flex-1 bg-hair" />{label}<span className="h-px flex-1 bg-hair" /></div>
}

export function Message({ agent, thread, message, said, seen, delivery, entering = false, live, step, failure, onRetry, onStop, onSendNow }: { agent: Agent; thread: SourcedThread; message: AgentMessage; said: (text: string) => boolean; seen: boolean; delivery?: Delivery; entering?: boolean; live: boolean; step?: string; failure?: string; onRetry?: () => unknown; onStop?: (agentId: string) => void; onSendNow?: () => void }) {
  const agents = useAgents().data
  const webhook = webhookOf(message.metadata)
  if (webhook && !callOf(message.metadata) && message.role === 'user') return <WebhookMessage webhook={webhook} at={thread.createdAt} />
  if (message.role === 'user') return <UserMessage message={message} seen={seen ? thread.id : undefined} delivery={delivery} entering={entering} onSendNow={onSendNow} />
  const moved = z.safeParse(Moved, message.metadata).data?.moved
  if (moved) return <MovedLine agentId={agent.id} threadId={moved} text={message.parts.flatMap((part) => part.type === 'text' ? [part.text] : []).join('')} />
  const author = z.safeParse(Addressed, message.metadata).data?.agentId ?? thread.lead
  const other = author === agent.id ? undefined : agents?.find((each) => each.id === author)
  const startedAt = thread.turns.find((turn) => turn.agentId === author)?.startedAt
  const again = (thread.ends.find((end) => end.agentId === author)?.failedInARow ?? 0) >= 2
  return <AgentReply agent={other ?? agent} named={!!other || thread.members.length > 1} threadId={thread.id} startedAt={startedAt} again={again} message={message} said={said} live={live} step={step} failure={failure} onRetry={onRetry} onStop={onStop && (() => onStop(author))} />
}

const Moved = z.object({ moved: z.string() })

function ErrorLines({ agentId, error, onRetry }: { agentId: string; error: string; onRetry?: () => unknown }) {
  const { head, hint } = errorParts(error)
  const rest = withoutRetry(hint).trim()
  const shown = rest && `, ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`
  return <span role="alert" className="flex min-h-5 items-center gap-2 text-sm text-body phone:text-base/[20px]">
    <I icon={AlertCircleIcon} size={15} className="shrink-0 text-fail" />
    <span className="min-w-0 flex-1 truncate">{shown ? head.replace(/[.!]$/, '') : head}{shown && <span className="text-mute">{shown.split(/(Setup)/).map((part, index) => part === 'Setup' ? <a key={index} href={`${agentPath({ agentId, dialog: 'setup', detail: 'general' })}`} className="text-hue-blue no-underline">Setup</a> : part)}</span>}</span>
    {onRetry && <span className="-my-1 shrink-0"><RetryButton onRetry={onRetry} /></span>}
  </span>
}

function AskedLine({ asked, helper, agentId, threadId }: { asked: Asked; helper?: Agent; agentId: string; threadId: string }) {
  return <StepLink href={artifactPath({ agentId, threadId, artifactId: `${THREAD_PREFIX}${asked.agentId}/${asked.threadId}` })} icon={helper && <Face agent={helper} size={18} />}>
    <span className="shrink-0">{asked.agentId === agentId ? 'Thread' : <>Asked <span className="font-medium">{helper?.name ?? 'an agent'}</span></>}</span>
    <span className="min-w-0 truncate"><span className="text-mute-2">· </span>{asked.question}</span>
  </StepLink>
}

function MovedLine({ agentId, threadId, text }: { agentId: string; threadId: string; text: string }) {
  return <div className="flex justify-center">
    <a href={threadRoute({ agentId, threadId })} className={cn(SYSTEM, 'max-w-full no-underline hover:text-ink')}><span className="truncate">{text || 'Moved to a new thread'}</span><span aria-hidden>›</span></a>
  </div>
}

export function JoinedLine({ name }: { name: string }) {
  return <div className={cn(SYSTEM, 'justify-center')}>{name} joined</div>
}

const STAGE_GRACE_MS = 1500
const LIVE_ROW = 'grid h-6 grid-cols-[28px_minmax(0,1fr)] items-center gap-2.5'
const STATUS_LINE = 'flex h-[22px] min-w-0 flex-1 items-center gap-2 text-sm text-ink phone:text-base/[20px]'

export function StoppedLine({ onRetry }: { onRetry?: () => unknown }) {
  return <span role="status" className={cn(LIVE_ROW, 'text-sm text-mute phone:text-base/[20px]')}><span /><span className="flex min-w-0 items-center gap-2">Stopped before replying{onRetry && <RetryButton onRetry={onRetry} />}</span></span>
}

const ByCoder = z.object({ coder: z.enum(CODERS), working: z.optional(z.boolean()) })

export function AgentReply({ agent, named = false, threadId: liveThread, startedAt, again = false, step: given, message, said, live: turning, failure, onRetry, onStop }: { agent: Agent; named?: boolean; threadId?: string; startedAt?: string; again?: boolean; step?: string; message: AgentMessage; said?: (text: string) => boolean; live: boolean; failure?: string; onRetry?: () => unknown; onStop?: () => void }) {
  const coder = z.safeParse(ByCoder, message.metadata).data
  const live = turning || coder?.working === true
  const name = coder ? CODER_LOOK[coder.coder].name : agent.name
  const face = (size: number) => coder ? <CoderMark coder={coder.coder} size={size} /> : <Face agent={agent} size={size} state={live ? 'working' : 'idle'} />
  const { agentId, threadId } = useContext(ChatFiles)
  const asks = useContext(ChatAsks)
  const parts = useContext(ChatParts)
  const [stopping, setStopping] = useState(false)
  const runStep = coder?.working ? 'Working' : undefined
  const wanted = stopping ? 'Stopping…' : given ?? runStep
  const step = live ? wanted : undefined
  const stop = onStop && !stopping ? () => { setStopping(true); void Promise.resolve(onStop()).finally(() => setTimeout(() => setStopping(false), 2000)) } : undefined
  const failed = (message.metadata as { failed?: boolean } | undefined)?.failed === true
  const blocks = failed || failure ? [] : blocksOf(message)
  const earlier = failed || failure ? [] : earlierText(message)
  const ids = changesOf(message)
  const thoughts = message.parts.flatMap((part) => part.type === 'reasoning' ? [{ text: part.text, state: part.state, ms: z.safeParse(ThoughtMeta, part.providerMetadata).data?.openhut.ms }] : [])
  const thought = live ? headingOf(thoughts.at(-1)?.text ?? '') : undefined
  const stored = workOf(message)
  const work = stored && withoutCards(live ? stored : endedWork(stored))
  const error = failure ?? (failed ? textOf(message) || CUT_OFF : errorUnder({ work, answered: blocks.length > 0 }) ?? (message.parts.some((part) => part.type !== 'step-start') && (message.metadata as { stopped?: unknown } | undefined)?.stopped !== true ? undefined : 'Stopped.'))
  const shownError = error !== undefined && error !== 'Stopped.' && again ? stillFailing(error) : error ?? ''
  const { spec, hasSpec } = useJsonRenderMessage(message.parts)
  const paths = live ? [] : homePathsIn(blocks.flatMap((block) => block.type === 'text' ? [block.text] : []).join('\n'))
  const found = useHomeFiles({ agentId, threadId, paths })
  const agents = useAgents().data ?? []
  const mentions = z.safeParse(Addressed, message.metadata).data?.mentions
  const stage = useRef<Stage>(undefined)
  const born = useRef(Date.now())
  const progress = `${message.parts.length}:${thoughts.at(-1)?.text.length ?? 0}:${stored?.calls.map((call) => call.status).join(',') ?? ''}`
  const moved = useRef({ progress, at: startedAt ? Date.parse(startedAt) : born.current })
  if (moved.current.progress !== progress) moved.current = { progress, at: Date.now() }
  const next = stageOf({ step, spoke: blocks.length > 0 })
  const sure = next !== 'thinking' || Date.now() - born.current > STAGE_GRACE_MS
  const key = `${threadId}:${agent.id}`
  if (live && sure) stage.current = advance({ key, next })
  const finished = !live && (blocks.length > 0 || error !== undefined)
  useEffect(() => { if (finished) forget(key) }, [finished, key])
  const shownStep = stage.current === 'thinking' && stageOf({ step, spoke: false }) !== 'thinking' ? undefined : step
  const handed = z.safeParse(Handed, message.metadata).data?.to.filter((id) => id !== agent.id) ?? []
  const waiting = live && !blocks.length
  const running = stored && splitLive({ work: stored, live }).running
  const carded = new Set(message.parts.flatMap((part) => part.type === 'data-artifact' && typeof (part.data as { id?: unknown }).id === 'string' ? [(part.data as { id: string }).id] : []))
  const linked = linkedArtifacts(blocks.map((block) => block.type === 'text' ? block.text : '').join('\n')).filter((id) => !carded.has(id))
  const typed = blocks.reduce((sum, block) => sum + (block.type === 'text' ? block.text.length : 0), 0)
  const [pausedAt, setPausedAt] = useState(-1)
  const paused = pausedAt === typed
  useEffect(() => {
    if (!live) return
    const timer = setTimeout(() => setPausedAt(typed), 3000)
    return () => clearTimeout(timer)
  }, [typed, live])
  const doing = shownStep && shownStep !== WAITING ? <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 truncate"><span className="shimmer">{running ? 'Working' : shownStep}</span></span><span className="text-mute"><Since from={moved.current.at} /></span></span>
    : shownStep === WAITING ? <span className="shimmer truncate">Waiting</span>
    : <Quiet key={moved.current.at} from={moved.current.at} busy={!!running}>{liveThread ? <WorkStatus threadId={liveThread} agentId={agent.id} thought={thought} from={moved.current.at} />
      : <span className="min-w-0 truncate"><span className="shimmer">{thought ?? 'Thinking'}</span></span>}</Quiet>
  const statusLine = <span className={STATUS_LINE}>{doing}{stop && <StopButton name={name} onStop={stop} />}</span>
  const header = named && <div className={cn(SYSTEM, 'justify-center')}>Message from <span className={cn('inline-flex items-center gap-1 font-medium text-body', live && 'talking')}>{face(16)}{name}</span></div>
  const working = live && blocks.length > 0 && !running && <span role="status" aria-hidden={!paused} className={cn(STATUS_LINE, 'transition-opacity duration-200', !paused && 'opacity-0')}><span className="shimmer">{shownStep && shownStep !== WAITING ? shownStep : 'Working'}</span></span>
  if (!live && error === 'Stopped.' && !message.parts.some((part) => part.type !== 'step-start')) return <StoppedLine onRetry={onRetry} />
  return <>{header}<div data-reply={message.id} data-author={agent.id} className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5">
    <Tooltip label={name} side="bottom"><span className={cn('-mt-1 grid size-7 shrink-0 place-items-center', live && !blocks.length && 'talking')}>{face(coder ? 22 : 28)}</span></Tooltip>
    <CopyMenu text={textOf(message)}><div className={cn(agentRowHeight({ named, answered: blocks.length > 0 || !!work }), 'flex min-w-0 flex-col gap-2 rounded-xl transition-[scale,box-shadow,background-color] pointer-coarse:select-none data-popup-open:-ml-2 data-popup-open:bg-card data-popup-open:pl-2 data-popup-open:pb-1.5 data-popup-open:shadow-menu')}>
      {thoughts.length > 0 && <Thoughts thoughts={thoughts} live={live} />}
      {earlier.map(({ text, at }) => <ReplyText key={`text-${at}`} live={false} found={found} text={withMentions({ text: bullets(media(text)), agents, mentions })} />)}
      {work && <WorkLine agent={agent} work={work} live={live} answered={blocks.length > 0} onRetry={onRetry} />}
      {waiting && <span role="status" className="flex min-w-0 items-center gap-2"><Orb state={running ? orbOf(running.tool) : 'solving'} size={20} label={name} />{statusLine}</span>}
      {blocks.map((block, index) => block.type === 'text'
        ? <ReplyText key={`text-${block.at}`} live={live && index === blocks.length - 1} found={found} text={withMentions({ text: live ? settled(bullets(media(block.text))) : bullets(media(block.text)), agents, mentions })} />
        : hasSpec && <MessageCard key="card" spec={spec} loading={live} />)}
      {ids.length > 0 && <asks.Cards agent={agent} ids={ids} />}
      {working}
      {message.parts.map((part, index) => part.type === 'data-webhook-setup' && <WebhookSetupCard key={index} agentId={agentId} card={part.data} done={said?.(doneText(part.data)) ?? false} />)}
      {message.parts.map((part, index) => part.type === 'data-artifact' && <parts.Artifact key={index} agentId={agentId} threadId={threadId} data={part.data} />)}
      {!live && linked.map((id) => <parts.Artifact key={id} agentId={agentId} threadId={threadId} data={{ id }} />)}
      {message.parts.flatMap((part) => part.type === 'data-runs' ? part.data.map((run) => <RunCard key={run.id} agentId={agentId} threadId={threadId} leadId={agent.id} run={run} />) : [])}
      {message.parts.flatMap((part, index) => part.type === 'data-asked' ? part.data.map((each, at) => <AskedLine key={`${index}-${at}`} asked={each} helper={agents.find((agent) => agent.id === each.agentId)} agentId={agentId} threadId={threadId} />) : [])}
      {message.parts.flatMap((part, index) => part.type === 'data-notified' ? part.data.map((each, at) => <NotifiedRow key={`${index}-${at}`} notified={each} />) : [])}
      {!live && error === 'Stopped.' && <span role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-body phone:-mt-1.5 phone:text-base/[20px] phone:min-h-[34px] phone:[&>button]:-my-[5px]"><span className="min-w-0 flex-1">{error}</span>{onRetry && <RetryButton onRetry={onRetry} />}</span>}
      {!live && !!error && error !== 'Stopped.' && <ErrorLines agentId={agent.id} error={shownError} onRetry={onRetry} />}
      {!live && <LearnedLines agentId={agent.id} learned={z.safeParse(Learned, message.metadata).data?.learned} />}
    </div></CopyMenu>
  </div>{handed.length > 0 && !live && <HandoffLine from={agent} to={handed.flatMap((id) => agents.find((each) => each.id === id) ?? [])} />}</>
}

const Learned = z.object({ learned: z.object({ skills: z.array(z.string()), remembered: z.array(z.string()) }) })
const skillName = (path: string) => (path.split('/').at(-2) ?? path).replace(/\.md$/, '').replace(/[-_]+/g, ' ')

function LearnedLines({ agentId, learned }: { agentId: string; learned?: z.infer<typeof Learned>['learned'] }) {
  if (!learned) return null
  return <div className="flex flex-col gap-1 text-[13px] text-mute">
    {learned.skills.map((path) => <a key={path} href={agentPath({ agentId, dialog: 'skills' })} className="flex min-w-0 items-center gap-1.5 text-mute no-underline hover:text-ink"><I icon={SparklesIcon} size={13} className="shrink-0" /><span className="truncate">Learned a skill: <span className="font-medium text-ink">{skillName(path)}</span></span></a>)}
    {learned.remembered.map((entry) => <a key={entry} href={agentPath({ agentId, dialog: 'memory' })} className="flex min-w-0 items-center gap-1.5 text-mute no-underline hover:text-ink"><I icon={SparklesIcon} size={13} className="shrink-0" /><span className="truncate">Remembered: {entry}</span></a>)}
  </div>
}

function ChatTable({ children }: { children?: ReactNode }) {
  const { agentId, threadId } = useContext(ChatFiles)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const scroller = box.current?.firstElementChild
    const table = scroller?.querySelector('table')
    if (!(scroller instanceof HTMLElement) || !table) return
    const fit = () => {
      const heads = [...table.rows[0]?.cells ?? []]
      table.style.tableLayout = ''
      heads.forEach((cell) => { cell.style.width = '' })
      if (table.offsetWidth <= scroller.clientWidth) return
      const pads = heads.map((cell) => parseFloat(getComputedStyle(cell).paddingLeft) + parseFloat(getComputedStyle(cell).paddingRight))
      const widths = fitColumns({ widths: heads.map((cell, index) => cell.offsetWidth - pads[index]!), room: pads.reduce((room, pad) => room - pad, scroller.clientWidth) })
      heads.forEach((cell, index) => { cell.style.width = `${widths[index]! + pads[index]!}px` })
      table.style.tableLayout = 'fixed'
    }
    const observer = new ResizeObserver(fit)
    observer.observe(scroller)
    return () => observer.disconnect()
  })
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const id = keepTable({ text: event.currentTarget.parentElement?.textContent ?? '', table: children })
    navigate(artifactPath({ agentId, threadId, artifactId: `${TABLE_PREFIX}${id}` }))
  }
  return <div ref={box} className="relative [&_th:last-child]:pr-10">
    <WideTable>{children}</WideTable>
    <Button variant="ghost" type="button" size="icon" className="absolute top-1 right-1 size-7 bg-card text-ink phone:size-7 phone:after:absolute phone:after:-inset-2" aria-label="Open table" title="Open table" onClick={open}><I icon={ArrowExpand01Icon} size={14} /></Button>
  </div>
}

const Strong = ({ children }: { children?: ReactNode }) => <strong>{children}</strong>
const REPLY_PARTS = { a: ChatLink, code: FileCode, pre: Code, input: TaskBox, table: ChatTable, img: ChatImage, strong: Strong }
const USER_PARTS = { a: ChatLink, code: FileCode, table: ChatTable }
const USER_PLUGINS = [remarkGfm, fileNames]

const NO_HTML: NonNullable<StreamdownProps['rehypePlugins']> = []

const ReplyText = memo(function ReplyText({ text, found, live }: { text: string; found: Set<string> | undefined; live: boolean }) {
  const plugins = useMemo(() => found?.size ? [remarkGfm, linkHomeFiles(found), fileLines] : [remarkGfm, fileLines], [found])
  return <div className="msg-t text-base/[22px]"><Streamdown prefix="sd" isAnimating={live} animated={{ animation: 'fadeIn', duration: 220 }} remarkPlugins={plugins} rehypePlugins={NO_HTML} components={REPLY_PARTS}>{text}</Streamdown></div>
})

const Handed = z.object({ handoff: z.literal('done'), to: z.array(z.string()) })

function HandoffLine({ from, to }: { from: Agent; to: Agent[] }) {
  if (!to.length) return null
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const here = event.currentTarget
    const next = [...document.querySelectorAll(to.map((agent) => `[data-author="${agent.id}"]`).join(','))].find((each) => here.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING)
    next?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  return <Button type="button" variant="bare" onClick={open} className={cn(SYSTEM, 'mx-auto h-auto max-w-full px-2 py-0.5 font-normal hover:text-ink')}>
    <span className="flex shrink-0 items-center gap-1 font-medium text-body"><Face agent={from} size={16} />{from.name}</span><span className="truncate">handed off to</span>
    {to.map((agent, index) => <span key={agent.id} className="flex shrink-0 items-center gap-1">{index > 0 && <span>and</span>}<span className="flex items-center gap-1 font-medium text-body"><Face agent={agent} size={16} />{agent.name}</span></span>)}
    <span aria-hidden>›</span>
  </Button>
}


function UserMessage({ message, seen, delivery, entering, onSendNow }: { message: AgentMessage; seen?: string; delivery?: Delivery; entering: boolean; onSendNow?: () => void }) {
  const [rising] = useState(entering)
  const text = textOf(message)
  const mentioned = filesNamedIn(text).map((path) => ({ url: path, filename: nameOf(path), mediaType: mediaTypeOf(path) }))
  const files = [...message.parts.flatMap((part) => part.type === 'file' ? [part] : []), ...mentioned]
  const call = callOf(message.metadata)
  const agents = useAgents().data ?? []
  const body = call ? <CallText label={call.label} text={text} /> : <Md text={withMentions({ text, agents, mentions: z.safeParse(Addressed, message.metadata).data?.mentions })} className="said [&>:last-child]:mb-0!" plugins={USER_PLUGINS} components={USER_PARTS} />
  const user = useMe().data?.user
  const me = user?.email
  const people = usePeople().data
  const author = senderOf({ message, people: [...user ? [user] : [], ...people ?? []] })
  const named = (email: string) => people?.find((person) => person.email === email)?.name || personName(email)
  const other = author && me && author !== me ? author : undefined
  const steerer = agents.find((each) => each.id === askerOf(message))
  if (other && call?.card) return <div className="flex flex-col items-end gap-1.5"><span className="text-[13px] text-mute">{named(other)}</span><CallCardMessage call={call} card={call.card} name={other} text={text} /></div>
  const sent = (list: typeof files) => list.map((file) => <SentFile key={file.url} name={file.filename ?? nameOf(file.url)} path={file.url} mediaType={file.mediaType} />)
  const images = files.filter((file) => RASTER.includes(file.mediaType))
  const docs = files.filter((file) => !RASTER.includes(file.mediaType))
  const sentFiles = files.length > 0 && <div className={cn('flex max-w-[78%] flex-col gap-1.5', other ? 'items-start' : 'items-end')}>
    {images.length > 0 && <div className={cn('flex flex-wrap gap-1.5', !other && 'justify-end', images.length > 1 && '[&_.thumb]:h-40')}>{sent(images)}</div>}
    {sent(docs)}
  </div>
  const bubble = (className: string) => text && <CopyMenu text={text}><div className={cn('max-w-[min(520px,78%)] rounded-xl px-3 py-1.5 text-base/[22px] [overflow-wrap:anywhere] transition-[scale,box-shadow] data-popup-open:scale-[1.03] data-popup-open:shadow-menu pointer-coarse:select-none', className)}><Folded>{body}</Folded></div></CopyMenu>
  if (other) return <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5">
    <Tooltip label={steerer?.name ?? named(other)} side="bottom"><span className="shrink-0">{steerer ? <Face agent={steerer} size={28} label={steerer.name} /> : <PersonFace name={named(other)} email={other} size={28} title="" />}</span></Tooltip>
    <div className="flex min-w-0 flex-col items-start gap-1">
      <span className="text-xs text-mute">{steerer?.name ?? named(other)}</span>
      {sentFiles}
      {bubble('rounded-tl-[4px] bg-[color-mix(in_oklch,var(--ink)_6%,transparent)] text-ink origin-top-left')}
      {delivery ? <DeliveryLine state={delivery} onSteer={onSendNow} seen={seen} /> : seen && <SeenBy threadId={seen} />}
    </div>
  </div>
  return <div data-moves={rising || undefined} className={cn('flex min-w-0 flex-col items-end gap-1.5', rising && 'animate-[bubblein_.22s_ease-out]')}>
    {sentFiles}
    {bubble('rounded-br-[4px] bg-primary text-primary-foreground dark:bg-[color-mix(in_oklch,var(--ink)_13%,var(--canvas))] dark:text-ink origin-bottom-right')}
    {delivery ? <DeliveryLine state={delivery} onSteer={onSendNow} seen={seen} /> : seen && <SeenBy threadId={seen} />}
  </div>
}

const DELIVERY = { queued: 'Queued · Waiting to be read', steering: 'Steer · Waiting to be read', waiting: 'Waiting to be read', steered: 'Steered · Read', read: 'Read' }

function DeliveryLine({ state, onSteer, seen }: { state: Delivery; onSteer?: () => void; seen?: string }) {
  const read = state === 'read' || state === 'steered'
  return <div className="flex h-6 max-w-full items-center gap-2 text-xs text-mute">
    <span role="status" className="flex min-w-0 items-center gap-1">
      {!read && <I icon={Clock01Icon} size={12} />}
      <span className="truncate">{DELIVERY[state]}</span>
    </span>
    {state === 'queued' && onSteer && <Button type="button" variant="bare" title="Stop the current reply and answer queued messages now" className={cn('h-6 shrink-0 rounded px-1.5 text-xs font-medium text-action hover:bg-hover', HIT_44)} onClick={onSteer}>Steer now</Button>}
    {seen && <SeenBy threadId={seen} />}
  </div>
}

const FOLD_PX = 264
const FOLD_OVER_PX = 400

function Folded({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setLong(el.scrollHeight > FOLD_OVER_PX)
    const watch = new ResizeObserver(() => setLong(el.scrollHeight > FOLD_OVER_PX))
    watch.observe(el.firstElementChild ?? el)
    return () => watch.disconnect()
  }, [])
  const folded = long && !open
  return <>
    <div ref={box} style={folded ? { maxHeight: FOLD_PX } : undefined} className={cn(folded && 'overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]')}><div>{children}</div></div>
    {long && <Button type="button" variant="bare" onClick={() => setOpen(!open)} className="mt-1 mb-0.5 h-auto p-0 text-sm font-medium text-inherit opacity-80 hover:opacity-100">{open ? 'Show less' : 'Show more'}</Button>}
  </>
}

function CopyMenu({ text, children }: { text: string; children: ReactElement }) {
  const touch = useMedia(TOUCH)
  const { copy, feedback } = useCopy()
  if (!touch || !text) return children
  return <><LongPressMenu cancelOnDrag menu={<DropdownMenuItem onClick={() => void copy(text)}><I icon={Copy01Icon} size={16} />Copy</DropdownMenuItem>}>{children}</LongPressMenu>{feedback}</>
}

function SentFile({ name, path, mediaType }: { name: string; path: string; mediaType: string }) {
  const { agentId, threadId, asleep } = useContext(ChatFiles)
  const download = useMutation({ mutationFn: () => saveFile({ agentId, threadId, path }) })
  const [broken, setBroken] = useState(false)
  const media = mediaTypeOf(path)
  const plays = playable(media) && !broken && (!asleep || Boolean(fileInHome(path)?.startsWith('uploads/')))
  const show = () => {
    if (opensInPane(path)) navigate(artifactPath({ agentId, threadId, artifactId: `${FILE_PREFIX}${path}` }))
    else if (!download.isPending) download.mutate()
  }
  const raster = RASTER.includes(mediaType)
  const thumb = useThumb({ agentId, threadId, path, mediaType })
  const size = useFileSize({ agentId, threadId, path: (raster && !thumb.isError) || plays ? '' : path })
  if (plays) return <MediaPlayer src={withBase(`${threadPath(threadId)}/files?${new URLSearchParams({ path })}`)} mediaType={media} name={name} onOpen={show} onError={() => setBroken(true)} />
  if (raster && thumb.isPending) return <span role="img" aria-label={`Loading ${name}`} className="thumb block aspect-[4/3] h-60 max-w-[70vw] rounded-2xl border-[0.5px] border-hair bg-soft motion-safe:animate-pulse" />
  return <>
    {thumb.data ? <Thumb src={thumb.data} name={name} onOpen={show} /> :
      <FileChip name={name} image={mediaType.startsWith('image/')} detail={size === undefined ? undefined : sizeOf(size)} onOpen={show} />}
    <Feedback error={download.error} message="Couldn’t download the file. Open it again to retry." />
  </>
}

function Thumb({ src, name, onOpen }: { src: string; name: string; onOpen: () => void }) {
  return <Button type="button" variant="bare" aria-label={`Open ${name}`} onClick={onOpen} className="thumb block h-60 w-fit max-w-full cursor-pointer overflow-hidden rounded-2xl border-[0.5px] border-hair bg-transparent p-0"><img src={src} alt={name} className="!m-0 block h-full w-auto max-w-[min(420px,70vw)] !rounded-none object-cover" /></Button>
}

function FileCode({ children, className }: { children?: ReactNode; className?: string }) {
  const path = typeof children === 'string' ? homeFile(children) : undefined
  if (path) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  return <code className={className}>{children}</code>
}

function MediaPlayer({ mediaType, ...props }: { src: string; mediaType: string; name: string; onOpen: () => void; onError: () => void }) {
  return mediaType.startsWith('video/') ? <VideoThumb {...props} /> : <AudioPlayer {...props} />
}

function OutMedia({ href, mediaType, children }: { href: string; mediaType: string; children?: ReactNode }) {
  const [broken, setBroken] = useState(false)
  if (broken) return <OutLink href={href}>{children}</OutLink>
  return <MediaPlayer src={href} mediaType={mediaType} name={nameOf(href.split(/[?#]/)[0]!)} onOpen={() => window.open(href, '_blank', 'noopener')} onError={() => setBroken(true)} />
}

function ChatImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const path = typeof src === 'string' ? homeFile(src) : undefined
  if (!path) return typeof src === 'string' ? <ZoomImage src={src} name={alt ?? nameOf(src)} className="max-w-[520px]" /> : null
  return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
}

function nameOf(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

type Block = { type: 'text'; text: string; at: number } | { type: 'card' }

const STEP_PARTS = new Set(['data-work', 'data-tool', 'data-calls'])

function stepAt(message: AgentMessage): number {
  const at = message.parts.findIndex((part) => STEP_PARTS.has(part.type))
  return at < 0 ? 0 : at
}

function earlierText(message: AgentMessage): { text: string; at: number }[] {
  return message.parts.slice(0, stepAt(message)).flatMap((part, at) => part.type === 'text' && part.text.trim() ? [{ text: part.text, at }] : [])
}

function blocksOf(message: AgentMessage): Block[] {
  const blocks: Block[] = []
  const from = stepAt(message)
  message.parts.slice(from).forEach((part, index) => {
    if (part.type === 'data-spec' && !blocks.some((block) => block.type === 'card')) blocks.push({ type: 'card' })
    if (part.type === 'text' && part.text) blocks.push({ type: 'text', text: part.text, at: from + index })
  })
  return blocks
}

export function workOf(message: AgentMessage): Work | undefined {
  const work = message.parts.filter((part) => part.type === 'data-work').at(-1)
  if (work) return work.data
  return legacyWork({ events: message.parts.flatMap((part) => part.type === 'data-tool' ? [part.data] : []), calls: message.parts.flatMap((part) => part.type === 'data-calls' ? part.data : []) })
}

export function ChatLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (href?.startsWith('#@')) return <Mention text={Children.toArray(children).join('')} agentId={href.slice(2) || undefined} />
  const path = href === undefined ? undefined : homeFile(href)
  if (path) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  const outMedia = href?.startsWith('https://') ? mediaTypeOf(href) : ''
  if (href && playable(outMedia)) return <OutMedia href={href} mediaType={outMedia}>{children}</OutMedia>
  const artifact = href?.match(ARTIFACT_LINK)?.[1]
  if (artifact) return <LinkedName id={artifact} href={href!} fallback={<OutLink href={href}>{children}</OutLink>} />
  return <OutLink href={href}>{children}</OutLink>
}

function LinkedName({ id, href, fallback }: { id: string; href: string; fallback: ReactNode }) {
  const { ArtifactName } = useContext(ChatParts)
  return <ArtifactName id={id} href={href} fallback={fallback} />
}

export function ChatMarkdown({ text }: { text: string }) {
  return <Md text={text} className="doc" />
}

export function changesOf(message: AgentMessage): string[] {
  return message.parts.flatMap((part) => part.type === 'data-asks' ? part.data : [])
}

export function uiMessageOf(message: ChatMessage): AgentMessage {
  return { id: message.id, role: message.role, metadata: message.metadata, parts: message.parts.flatMap((part): AgentPart[] => {
    if (part.type === 'text' && typeof part.text === 'string') return [{ type: 'text', text: part.text }]
    if (part.type === 'reasoning' && typeof part.text === 'string') return [{ type: 'reasoning', text: part.text, state: part.state === 'streaming' ? 'streaming' : 'done', providerMetadata: z.safeParse(ThoughtMeta, part.providerMetadata).data }]
    if (part.type === 'data-tool') return [{ type: 'data-tool', data: z.safeParse(ToolProgress, part.data).data ?? {} }]
    if (part.type === 'data-work') return z.safeParse(Work, part.data).data ? [{ type: 'data-work', id: 'work', data: z.parse(Work, part.data) }] : []
    if (part.type === 'data-calls') return [{ type: 'data-calls', data: z.safeParse(z.array(ChatCall), part.data).data ?? [] }]
    if (part.type === 'data-asks' || part.type === 'data-changes') return [{ type: 'data-asks', data: z.safeParse(z.array(z.string()), part.data).data ?? [] }]
    if (part.type === 'data-webhook-setup') return z.safeParse(WebhookSetup, part.data).data ? [{ type: 'data-webhook-setup', data: z.parse(WebhookSetup, part.data) }] : []
    if (part.type === 'data-artifact') return [{ type: 'data-artifact', data: part.data }]
    if (part.type === 'data-runs') return [{ type: 'data-runs', data: z.safeParse(z.array(StartedRun), part.data).data ?? [] }]
    if (part.type === 'data-asked') return [{ type: 'data-asked', data: z.safeParse(z.array(Asked), part.data).data ?? [] }]
    if (part.type === 'data-notified') return z.safeParse(Notified, part.data).data ? [{ type: 'data-notified', data: z.parse(Notified, part.data) }] : []
    if (part.type === 'data-spec') return [{ type: 'data-spec', data: part.data as SpecDataPart }]
    if (part.type === 'data-step') return [{ type: 'data-step', data: {} }]
    if (part.type === 'file' && typeof part.url === 'string' && typeof part.mediaType === 'string') return [{ type: 'file', url: part.url, mediaType: part.mediaType, filename: typeof part.filename === 'string' ? part.filename : undefined }]
    return []
  }) }
}

function textOf(message: AgentMessage) {
  return replyText(message.parts)
}

