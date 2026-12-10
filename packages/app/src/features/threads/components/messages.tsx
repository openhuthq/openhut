import { createPortal } from 'react-dom'
import { Children, createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type ComponentType, type MouseEvent } from 'react'
import * as z from 'zod/mini'
import { threadRoute } from '@/config/paths'
import type { UIMessage } from 'ai'
import Markdown, { type Options as MarkdownOptions } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { SpecDataPart } from '@json-render/core'
import { useJsonRenderMessage } from '@json-render/react'
import { AlertCircleIcon, Clock01Icon, Copy01Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { advance, forget, stageOf, type Stage } from '@/lib/stage'
import { ChatCall, ToolProgress, WAITING, Work, type ChatMessage, type TurnStatus } from '@openhut/common/threads/thread.ts'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'
import { Mention } from '@/features/threads/components/mention-layer'
import { useOwner, usePeople } from '@/lib/queries/people'
import { personName, sizeOf } from '@/lib/format'
import { Face } from '@/components/agent-face'
import { Tooltip } from '@/components/ui/tooltip'
import { PersonFace } from '@/components/custom/person-face'
import { useAgents } from '@/lib/queries/agents'
import { agentPath } from '@/config/paths'
import { Addressed, withMentions } from '@/features/threads/members'
import { useFileSize, useHomeFiles, useThumb } from '@/features/threads/api/threads'
import { replyText } from '@openhut/common/threads/reply.ts'
import { Notified, placeName, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { doneText, WebhookSetup, WebhookSetupCard } from '@/features/threads/components/webhook-setup-card'
import { fileLines, fileNames, filesNamedIn, homeFile, homePathsIn, linkHomeFiles, RASTER } from '@/features/threads/files'
import { agentRowHeight, orbOf, splitLive, CUT_OFF, endedWork, errorParts, errorUnder, headingOf, legacyWork, stillFailing, withoutCards, withoutRetry } from '@/features/threads/steps'
import { RetryButton, StopButton, Thoughts, WorkLine } from '@/features/threads/components/work'
import { Orb } from '@/components/orb'
import { MessageCard } from '@/features/threads/components/card'
import { bullets, media, settled, words } from '@/lib/markdown'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { CoderRun } from '@openhut/common/threads/coder.ts'
import { CoderCard } from '@/features/threads/components/coder-card'
import { Code, Md, OutLink, TaskBox, WideTable } from '@/components/markdown'
import { Quiet, SeenBy, Since, WorkStatus } from '@/features/threads/components/live'
import { CallText, webhookOf, WebhookMessage } from '@/features/threads/components/webhook-message'
import { callOf } from '@/lib/webhook-call'
import { CallCardMessage } from '@/components/call-card'
import { FileChip } from '@/features/threads/components/file-drop'
import { ZoomImage } from '@/features/threads/components/image-viewer'

const SYSTEM = 'flex min-w-0 items-center gap-1.5 text-[13px]/[18px] text-mute'

const Asked = z.object({ agentId: z.string(), threadId: z.string(), question: z.string() })
type Asked = z.infer<typeof Asked>

export type AgentMessage = UIMessage<unknown, { tool: ToolProgress; calls: ChatCall[]; work: Work; spec: SpecDataPart; asks: string[]; notified: Notified; 'webhook-setup': WebhookSetup; artifact: unknown; coder: CoderRun; tasks: unknown; asked: Asked[]; step: Record<string, never>; status: TurnStatus }>
type AgentPart = AgentMessage['parts'][number]
const ThoughtMeta = z.object({ openhut: z.object({ ms: z.number() }) })

export const ChatFiles = createContext<{ agentId: string; threadId: string; show: (path: string) => void }>({ agentId: '', threadId: '', show: () => undefined })


export type AskSlots = { Cards: ComponentType<{ agent: Agent; ids: string[] }>; Pending: ComponentType<{ agent: Agent; threadId: string; shown: Set<string> }> }

export const ChatAsks = createContext<AskSlots>({ Cards: () => null, Pending: () => null })

export const ThinkingDock = createContext<HTMLElement | null>(null)
export const ChatParts = createContext<{ Artifact: ComponentType<{ agentId: string; threadId: string; data: unknown }> }>({ Artifact: () => null })

function NotifiedRow({ notified }: { notified: Notified[number] }) {
  return <span className={cn(SYSTEM, 'self-center')} title={notified.text}>Posted in <PlaceIcon platform={notified.place.platform} size={14} /><span className="font-medium text-body">{placeName(notified.place)}</span></span>
}

export function Day({ iso }: { iso: string }) {
  const date = new Date(iso)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000)
  const label = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' })
  return <div className="flex items-center gap-3 text-xs text-mute-2"><span className="h-px flex-1 bg-hair" />{label}<span className="h-px flex-1 bg-hair" /></div>
}

export function Message({ agent, thread, message, said, seen, queued = false, live, step, failure, onRetry, onStop }: { agent: Agent; thread: SourcedThread; message: AgentMessage; said: (text: string) => boolean; seen: boolean; queued?: boolean; live: boolean; step?: string; failure?: string; onRetry?: () => unknown; onStop?: (agentId: string) => void }) {
  const agents = useAgents().data
  const webhook = webhookOf(message.metadata)
  if (webhook && !callOf(message.metadata) && message.role === 'user') return <WebhookMessage webhook={webhook} at={thread.createdAt} />
  if (message.role === 'user') return <UserMessage message={message} seen={seen ? thread.id : undefined} queued={queued} />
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

function AskedCard({ asked, helper }: { asked: Asked; helper?: Agent }) {
  return <a href={threadRoute({ agentId: asked.agentId, threadId: asked.threadId })} className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 text-sm no-underline hover:bg-hover">
    {helper ? <Face agent={helper} size={24} /> : <span />}
    <span className="min-w-0"><span className="block font-medium text-ink">{helper?.name ?? 'Agent'}</span><span className="block truncate text-body">{asked.question}</span></span>
    <span className="text-body">Open thread ›</span>
  </a>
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

export function AgentReply({ agent, named = false, threadId: liveThread, startedAt, again = false, step: given, message, said, live, failure, onRetry, onStop }: { agent: Agent; named?: boolean; threadId?: string; startedAt?: string; again?: boolean; step?: string; message: AgentMessage; said?: (text: string) => boolean; live: boolean; failure?: string; onRetry?: () => unknown; onStop?: () => void }) {
  const { agentId, threadId } = useContext(ChatFiles)
  const asks = useContext(ChatAsks)
  const parts = useContext(ChatParts)
  const [stopping, setStopping] = useState(false)
  const wanted = stopping ? 'Stopping…' : given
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
  const dock = useContext(ThinkingDock)
  const waiting = live && !blocks.length
  const running = stored && splitLive({ work: stored, live }).running
  const typed = blocks.reduce((sum, block) => sum + (block.type === 'text' ? block.text.length : 0), 0)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    setPaused(false)
    if (!live) return
    const timer = setTimeout(() => setPaused(true), 3000)
    return () => clearTimeout(timer)
  }, [typed, live])
  const status = waiting && <div role="status" className="mb-3 flex h-8 min-w-0 items-center gap-2.5 pl-0.5 text-sm text-ink phone:text-base/[20px]">
    <span className="grid size-8 shrink-0 place-items-center"><Orb state={running ? orbOf(running.tool) : 'solving'} size={28} label={agent.name} /></span>
    {shownStep && shownStep !== WAITING ? <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 truncate"><span className="shimmer">{shownStep}</span></span><span className="text-mute"><Since from={moved.current.at} /></span></span>
      : shownStep === WAITING ? <span className="shimmer truncate">Waiting</span>
      : <Quiet key={moved.current.at} from={moved.current.at} busy={!!running}>{liveThread ? <WorkStatus threadId={liveThread} agentId={agent.id} thought={thought} from={moved.current.at} />
        : <span className="min-w-0 truncate"><span className="shimmer">{thought ?? 'Thinking'}</span></span>}</Quiet>}
    {stop && <StopButton name={agent.name} onStop={stop} />}
  </div>
  const docked = status && dock ? createPortal(status, dock) : status
  const working = live && blocks.length > 0 && !running && paused && <div role="status" className="mb-3 flex h-8 items-center pl-0.5 text-sm phone:text-base/[20px]"><span className="shimmer">{shownStep && shownStep !== WAITING ? shownStep : 'Working'}</span></div>
  const shows = message.parts.some((part) => part.type === 'data-coder') || thoughts.some((each) => each.text.trim()) || !!(work && waiting ? splitLive({ work, live }).finished : work)?.calls.length || ids.length > 0 || earlier.length > 0
  if (waiting && !shows) return docked
  if (!live && error === 'Stopped.' && !message.parts.some((part) => part.type !== 'step-start')) return <span role="status" className="-mt-3 flex flex-wrap items-center gap-x-2 pl-[38px] text-sm text-mute phone:-mt-2">Stopped before replying{onRetry && <RetryButton onRetry={onRetry} />}</span>
  return <>{waiting && docked}{named && !waiting && <div className={cn(SYSTEM, 'justify-center')}>Message from <span className={cn('inline-flex items-center gap-1 font-medium text-body', live && 'talking')}><Face agent={agent} size={16} />{agent.name}</span></div>}<div data-reply={message.id} data-author={agent.id} className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5">
    <Tooltip label={agent.name} side="bottom"><span className={cn('-mt-1 shrink-0', live && !blocks.length && 'talking')}><Face agent={agent} size={28} /></span></Tooltip>
    <CopyMenu text={textOf(message)}><div className={cn(agentRowHeight({ named, answered: blocks.length > 0 || !!work }), 'flex min-w-0 flex-col gap-2 rounded-xl transition-[scale,box-shadow,background-color] pointer-coarse:select-none data-popup-open:-ml-2 data-popup-open:bg-card data-popup-open:pl-2 data-popup-open:pb-1.5 data-popup-open:shadow-menu')}>
      {thoughts.length > 0 && <Thoughts thoughts={thoughts} live={live} />}
      {earlier.map((text, index) => <ReplyText key={`earlier-${index}`} live={false} found={found} text={withMentions({ text: bullets(media(text)), agents, mentions })} />)}
      {work && <WorkLine agent={agent} work={work} live={live} answered={blocks.length > 0} docked={waiting} onRetry={onRetry} />}
      {blocks.map((block, index) => block.type === 'text'
        ? <ReplyText key={index} id={`${message.id}:${index}`} live={live && index === blocks.length - 1} found={found} text={withMentions({ text: live ? settled(bullets(media(block.text))) : bullets(media(block.text)), agents, mentions })} />
        : hasSpec && <MessageCard key={index} spec={spec} loading={live} />)}
      {ids.length > 0 && <asks.Cards agent={agent} ids={ids} />}
      {working && (dock ? createPortal(working, dock) : working)}
      {message.parts.map((part, index) => part.type === 'data-webhook-setup' && <WebhookSetupCard key={index} agentId={agentId} card={part.data} done={said?.(doneText(part.data)) ?? false} />)}
      {message.parts.map((part, index) => part.type === 'data-coder' && <CoderCard key={index} run={part.data} agentId={agentId} threadId={threadId} Page={parts.Artifact} />)}
      {message.parts.map((part, index) => part.type === 'data-artifact' && <parts.Artifact key={index} agentId={agentId} threadId={threadId} data={part.data} />)}
      {message.parts.flatMap((part, index) => part.type === 'data-asked' ? part.data.map((each, at) => <AskedCard key={`${index}-${at}`} asked={each} helper={agents.find((agent) => agent.id === each.agentId)} />) : [])}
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

const REPLY_PARTS = { a: ChatLink, code: FileCode, pre: Code, input: TaskBox, table: WideTable, img: ChatImage }
const USER_PARTS = { a: ChatLink, code: FileCode }
const USER_PLUGINS = [remarkGfm, fileNames]

const LIVE_WORDS = [words]
const WORD_FADE_MS = 350
const STOP_GAP_MS = 2000

const ReplyText = memo(function ReplyText({ id, text, found, live }: { id?: string; text: string; found: Set<string> | undefined; live: boolean }) {
  const plugins = useMemo(() => found?.size ? [remarkGfm, linkHomeFiles(found), fileLines] : [remarkGfm, fileLines], [found])
  const [still] = useState(() => live || !id ? undefined : stillAfterStop(id))
  const rehype = useMemo((): MarkdownOptions['rehypePlugins'] => live && id ? [[words, { seen: (count: number) => noteShown({ id, count }) }]] : live ? LIVE_WORDS : still === undefined ? undefined : [[words, still]], [live, id, still])
  return <div className="msg-t text-base/[22px]"><Markdown remarkPlugins={plugins} rehypePlugins={rehype} components={REPLY_PARTS}>{text}</Markdown></div>
})

const shownWords = new Map<string, { count: number; at: number }[]>()

function noteShown({ id, count }: { id: string; count: number }) {
  const seen = shownWords.get(id) ?? []
  if (seen.at(-1)?.count !== count) seen.push({ count, at: Date.now() })
  shownWords.set(id, seen.slice(-20))
  if (shownWords.size > 50) shownWords.delete(shownWords.keys().next().value ?? '')
}

function stillAfterStop(id: string): { still: number; ageOf: (index: number) => number } | undefined {
  const seen = shownWords.get(id)
  shownWords.delete(id)
  const now = Date.now()
  if (!seen?.length || now - (seen.at(-1)?.at ?? 0) > STOP_GAP_MS) return undefined
  const still = seen.filter((each) => each.at <= now - WORD_FADE_MS).at(-1)?.count ?? 0
  return { still, ageOf: (index) => now - (seen.find((each) => each.count > index)?.at ?? now) }
}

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

export const Authored = z.object({ author: z.string() })

function UserMessage({ message, seen, queued = false }: { message: AgentMessage; seen?: string; queued?: boolean }) {
  const text = textOf(message)
  const mentioned = filesNamedIn(text).map((path) => ({ url: path, filename: nameOf(path), mediaType: mediaTypeOf(path) }))
  const files = [...message.parts.flatMap((part) => part.type === 'file' ? [part] : []), ...mentioned]
  const author = z.safeParse(Authored, message.metadata).data?.author
  const call = callOf(message.metadata)
  const agents = useAgents().data ?? []
  const body = call ? <CallText label={call.label} text={text} /> : <Md text={withMentions({ text, agents, mentions: z.safeParse(Addressed, message.metadata).data?.mentions })} className="said [&>:last-child]:mb-0!" plugins={USER_PLUGINS} components={USER_PARTS} />
  const me = useOwner()
  const people = usePeople().data
  const named = (email: string) => people?.find((person) => person.email === email)?.name || personName(email)
  const other = author && me && author !== me ? author : undefined
  if (other && call?.card) return <div className="flex flex-col items-end gap-1.5"><span className="text-[13px] text-mute">{named(other)}</span><CallCardMessage call={call} card={call.card} name={other} text={text} /></div>
  const sent = (list: typeof files) => list.map((file) => <SentFile key={file.url} name={file.filename ?? nameOf(file.url)} path={file.url} mediaType={file.mediaType} />)
  const images = files.filter((file) => RASTER.includes(file.mediaType))
  const docs = files.filter((file) => !RASTER.includes(file.mediaType))
  const sentFiles = files.length > 0 && <div className={cn('flex max-w-[78%] flex-col gap-1.5', other ? 'items-start' : 'items-end')}>
    {images.length > 0 && <div className={cn('flex flex-wrap gap-1.5', !other && 'justify-end', images.length > 1 && '[&_img]:h-40 [&_img]:w-auto')}>{sent(images)}</div>}
    {sent(docs)}
  </div>
  const bubble = (className: string) => text && <CopyMenu text={text}><div className={cn('max-w-[min(520px,78%)] rounded-xl px-3 py-1.5 text-base/[22px] [overflow-wrap:anywhere] transition-[scale,box-shadow] data-popup-open:scale-[1.03] data-popup-open:shadow-menu pointer-coarse:select-none', className)}><Folded>{body}</Folded></div></CopyMenu>
  if (other) return <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5">
    <Tooltip label={named(other)} side="bottom"><span className="shrink-0"><PersonFace name={named(other)} email={other} size={28} title="" /></span></Tooltip>
    <div className="flex min-w-0 flex-col items-start gap-1">
      <span className="text-xs text-mute">{named(other)}</span>
      {sentFiles}
      {bubble('rounded-tl-[4px] bg-[color-mix(in_oklch,var(--ink)_6%,transparent)] text-ink origin-top-left')}
      {queued ? <Queued /> : seen && <SeenBy threadId={seen} />}
    </div>
  </div>
  return <div className="flex min-w-0 flex-col items-end gap-1.5">
    {sentFiles}
    {bubble('rounded-br-[4px] bg-primary text-primary-foreground dark:bg-[color-mix(in_oklch,var(--ink)_13%,var(--canvas))] dark:text-ink origin-bottom-right')}
    {queued ? <Queued /> : seen && <SeenBy threadId={seen} />}
  </div>
}

function Queued() {
  return <span title="Sent. It's answered after the current reply" className="flex items-center gap-1 text-xs text-mute motion-safe:animate-[fadein_.2s_ease-out]"><I icon={Clock01Icon} size={12} />Queued</span>
}

const FOLD_PX = 264
const FOLD_OVER_PX = 400

function Folded({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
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
  if (!touch || !text) return children
  return <LongPressMenu menu={<DropdownMenuItem onClick={() => void copyText(text).then((copied) => { if (copied) toast('Copied') })}><I icon={Copy01Icon} size={16} />Copy</DropdownMenuItem>}>{children}</LongPressMenu>
}

function SentFile({ name, path, mediaType }: { name: string; path: string; mediaType: string }) {
  const { agentId, threadId, show } = useContext(ChatFiles)
  const thumb = useThumb({ agentId, threadId, path, mediaType })
  const size = useFileSize({ agentId, threadId, path: thumb ? '' : path })
  if (!thumb) return <FileChip name={name} image={mediaType.startsWith('image/')} detail={size === undefined ? undefined : sizeOf(size)} onOpen={() => show(path)} />
  return <Thumb src={thumb} name={name} onOpen={() => show(path)} />
}

function Thumb({ src, name, onOpen }: { src: string; name: string; onOpen: () => void }) {
  return <Button type="button" variant="bare" aria-label={`Open ${name}`} onClick={onOpen} className="block h-auto w-fit max-w-full cursor-pointer overflow-hidden rounded-2xl border-[0.5px] border-hair bg-transparent p-0"><img src={src} alt={name} className="!m-0 block max-h-[320px] w-auto max-w-[min(420px,70vw)] !rounded-none object-cover" /></Button>
}

function FileCode({ children, className }: { children?: ReactNode; className?: string }) {
  const path = typeof children === 'string' ? homeFile(children) : undefined
  if (path) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  return <code className={className}>{children}</code>
}

const MEDIA_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }

function ChatImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const path = typeof src === 'string' ? homeFile(src) : undefined
  if (!path) return typeof src === 'string' ? <ZoomImage src={src} name={alt ?? nameOf(src)} className="max-w-[520px]" /> : null
  return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
}

function mediaTypeOf(path: string) {
  return MEDIA_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? ''
}

function nameOf(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

type Block = { type: 'text'; text: string } | { type: 'card' }

const STEP_PARTS = new Set(['data-work', 'data-tool', 'data-calls'])

function stepAt(message: AgentMessage): number {
  const at = message.parts.findIndex((part) => STEP_PARTS.has(part.type))
  return at < 0 ? 0 : at
}

function earlierText(message: AgentMessage): string[] {
  return message.parts.slice(0, stepAt(message)).flatMap((part) => part.type === 'text' && part.text.trim() ? [part.text] : [])
}

function blocksOf(message: AgentMessage): Block[] {
  const blocks: Block[] = []
  for (const part of message.parts.slice(stepAt(message))) {
    if (part.type === 'data-spec' && !blocks.some((block) => block.type === 'card')) blocks.push({ type: 'card' })
    if (part.type === 'text' && part.text) blocks.push({ type: 'text', text: part.text })
  }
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
  return <OutLink href={href}>{children}</OutLink>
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
    if (part.type === 'data-coder') return z.safeParse(CoderRun, part.data).data ? [{ type: 'data-coder', id: String(part.id ?? ''), data: z.parse(CoderRun, part.data) }] : []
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

