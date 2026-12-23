import { instantMotion } from '@/lib/motion'
import { Children, createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type ComponentType, type MouseEvent } from 'react'
import * as z from 'zod/mini'
import { artifactPath, threadRoute } from '@/config/paths'
import type { UIMessage } from 'ai'
import { Streamdown, type StreamdownProps } from 'streamdown'
import remarkGfm from 'remark-gfm'
import type { SpecDataPart } from '@json-render/core'
import { useJsonRenderMessage } from '@json-render/react'
import { AlertCircleIcon, Copy01Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { advance, forget, stageOf, type Stage } from '@/features/threads/stage'
import { ChatCall, homePathsIn, ToolProgress, WAITING, Work, type ChatMessage, type PartKind, type TurnStatus } from '@openhut/common/threads/thread.ts'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { type Delivery } from '@/features/threads/rows'
import { Mention } from '@/features/threads/components/mention-layer'
import { Face } from '@/components/bot-face'
import { Tooltip } from '@/components/ui/tooltip'
import { useBots } from '@/db/bots'
import { botPath } from '@/config/paths'
import { Addressed, withMentions } from '@/features/threads/members'
import { useHomeFiles } from '@/features/threads/api/threads'
import { replyText } from '@openhut/common/threads/reply.ts'
import { Notified, placeName, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { WebhookSetup, WebhookSetupCard } from '@/features/threads/components/webhook-setup-card'
import { fileLines, fileNames, hasInlineVideo, homeFile, linkHomeFiles, mediaTypeOf, playable } from '@/features/threads/files'
import { liveActivity, orbOf, splitLive, CUT_OFF, endedWork, errorParts, errorUnder, headingOf, legacyWork, stillFailing, withoutCards, withoutRetry } from '@/features/threads/steps'
import { RetryButton, StepLink, StopButton, Thoughts, WorkLine } from '@/features/threads/components/work'
import { Orb } from '@/features/threads/components/orb'
import { MessageCard } from '@/features/threads/components/card'
import { bullets, media, settled } from '@/lib/markdown'
import { useCopy } from '@/components/copy-button'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { tokenLabel } from '@/lib/format'
import { CODER_LOOK, CODERS } from '@openhut/common/bots/bot.ts'
import { CoderMark } from '@/components/coder-mark'
import { StartedRun } from '@openhut/common/threads/delegation.ts'
import { RunCard } from '@/features/threads/components/run-card'
import { THREAD_PREFIX } from '@/config/paths'
import { Code, EXTENSIONS, Md, OutLink, Rendered, TaskBox, tree } from '@/components/markdown'
import { usePresence } from '@/db/presence'
import { WorkStatus } from '@/features/threads/components/live'
import { webhookOf, WebhookMessage } from '@/features/threads/components/webhook-message'
import { callOf } from '@/lib/webhook-call'
import { SentFile, FileCode, OutMedia, ChatImage, nameOf, ChatTable } from '@/features/threads/components/chat-files'
import { UserMessage } from '@/features/threads/components/user-message'

const SYSTEM = 'flex min-w-0 items-center gap-1.5 text-caption text-mute'

const Asked = z.object({ agentId: z.string(), threadId: z.string(), question: z.string() })
type Asked = z.infer<typeof Asked>

export type BotMessage = UIMessage<unknown, { tool: ToolProgress; calls: ChatCall[]; work: Work; spec: SpecDataPart; asks: string[]; notified: Notified; 'webhook-setup': WebhookSetup; artifact: unknown; tasks: unknown; asked: Asked[]; runs: StartedRun[]; step: Record<string, never>; status: TurnStatus }>
type BotPart = BotMessage['parts'][number]
const ThoughtMeta = z.object({ openhut: z.object({ ms: z.number() }) })

export const ChatFiles = createContext({ agentId: '', threadId: '' })

export type AskSlots = { Cards: ComponentType<{ bot: Bot; ids: string[] }>; Pending: ComponentType<{ bot: Bot; threadId: string; shown: Set<string> }> }

export const ChatAsks = createContext<AskSlots>({ Cards: () => null, Pending: () => null })

export const ChatParts = createContext<{ Artifact: ComponentType<{ botId: string; threadId: string; data: unknown }>; ArtifactName: ComponentType<{ id: string; href: string; fallback: ReactNode }> }>({ Artifact: () => null, ArtifactName: () => null })

// A link to one of this app's artifacts (…/bots/<bot>/a/art_…, or /agents/ before the rename): it shows as the artifact's card.
const ARTIFACT_LINK = /\/(?:bots|agents)\/[\w-]+\/a\/(art_[a-z0-9]+)/
const linkedArtifacts = (text: string): string[] => [...new Set([...text.matchAll(new RegExp(ARTIFACT_LINK, 'g'))].map((match) => match[1]!))]

function NotifiedRow({ notified }: { notified: Notified[number] }) {
  return <span className={cn(SYSTEM, 'self-center')} title={notified.text}>Posted in <PlaceIcon platform={notified.place.platform} size={14} /><span className="font-medium text-body">{placeName(notified.place)}</span></span>
}

export function Day({ iso }: { iso: string }) {
  const date = new Date(iso)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000)
  const label = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' })
  return <div className="flex items-center gap-3 text-xs text-mute-2"><span className="h-px flex-1 bg-hair" />{label}<span className="h-px flex-1 bg-hair" /></div>
}

export const Message = memo(function Message({ bot, thread, message, done = false, seen, delivery, entering = false, live, step, failure, onRetry, onStop, onSendNow }: { bot: Bot; thread: SourcedThread; message: BotMessage; done?: boolean; seen: boolean; delivery?: Delivery; entering?: boolean; live: boolean; step?: string; failure?: string; onRetry?: (message: BotMessage) => unknown; onStop?: (botId: string) => void; onSendNow?: () => void }) {
  const bots = useBots().data
  const webhook = webhookOf(message.metadata)
  if (webhook && !callOf(message.metadata) && message.role === 'user') return <WebhookMessage webhook={webhook} at={thread.createdAt} />
  if (message.role === 'user') return <UserMessage message={message} seen={seen ? thread.id : undefined} delivery={delivery} entering={entering} onSendNow={onSendNow} />
  const moved = z.safeParse(Moved, message.metadata).data?.moved
  if (moved) return <MovedLine botId={bot.id} threadId={moved} text={message.parts.flatMap((part) => part.type === 'text' ? [part.text] : []).join('')} />
  const author = z.safeParse(Addressed, message.metadata).data?.agentId ?? thread.lead
  const other = author === bot.id ? undefined : bots?.find((each) => each.id === author)
  const startedAt = thread.turns.find((turn) => turn.agentId === author)?.startedAt
  const again = (thread.ends.find((end) => end.agentId === author)?.failedInARow ?? 0) >= 2
  return <BotReply bot={other ?? bot} named={!!other || thread.members.length > 1} threadId={thread.id} startedAt={startedAt} again={again} message={message} done={done} live={live} step={step} failure={failure} onRetry={onRetry && (() => onRetry(message))} onStop={onStop && (() => onStop(author))} />
})

const Moved = z.object({ moved: z.string() })

function ErrorLines({ botId, error, onRetry }: { botId: string; error: string; onRetry?: () => unknown }) {
  const { head, hint } = errorParts(error)
  const rest = withoutRetry(hint).trim()
  const shown = rest && `, ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`
  return <span role="alert" className="flex min-h-5 items-center gap-2 text-sm text-body phone:text-base/[20px]">
    <I icon={AlertCircleIcon} size={15} className="shrink-0 text-fail" />
    <span className="min-w-0 flex-1 truncate">{shown ? head.replace(/[.!]$/, '') : head}{shown && <span className="text-mute">{shown.split(/(Setup)/).map((part, index) => part === 'Setup' ? <a key={index} href={`${botPath({ botId, dialog: 'setup', detail: 'general' })}`} className="text-hue-blue no-underline">Setup</a> : part)}</span>}</span>
    {onRetry && <span className="-my-1 shrink-0"><RetryButton onRetry={onRetry} /></span>}
  </span>
}

function AskedLine({ asked, helper, botId, threadId }: { asked: Asked; helper?: Bot; botId: string; threadId: string }) {
  return <StepLink href={artifactPath({ botId, threadId, artifactId: `${THREAD_PREFIX}${asked.agentId}/${asked.threadId}` })} icon={helper && <Face bot={helper} size={18} />}>
    <span className="shrink-0">{asked.agentId === botId ? 'Thread' : <>Asked <span className="font-medium">{helper?.name ?? 'a bot'}</span></>}</span>
    <span className="min-w-0 truncate"><span className="text-mute-2">· </span>{asked.question}</span>
  </StepLink>
}

function MovedLine({ botId, threadId, text }: { botId: string; threadId: string; text: string }) {
  return <div className="flex justify-center">
    <a href={threadRoute({ botId, threadId })} className={cn(SYSTEM, 'max-w-full no-underline hover:text-ink')}><span className="truncate">{text || 'Moved to a new thread'}</span><span aria-hidden>›</span></a>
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

const Used = z.object({ tokens: z.number() })
const ByCoder = z.object({ coder: z.enum(CODERS), working: z.optional(z.boolean()) })

export function BotReply({ bot, named = false, threadId: liveThread, startedAt, again = false, step: given, message, done = false, live: turning, failure, onRetry, onStop }: { bot: Bot; named?: boolean; threadId?: string; startedAt?: string; again?: boolean; step?: string; message: BotMessage; done?: boolean; live: boolean; failure?: string; onRetry?: () => unknown; onStop?: () => void }) {
  const coder = z.safeParse(ByCoder, message.metadata).data
  const live = turning || coder?.working === true
  const name = coder ? CODER_LOOK[coder.coder].name : bot.name
  const face = (size: number) => coder ? <CoderMark coder={coder.coder} size={size} /> : <Face bot={bot} size={size} state={live ? 'working' : 'idle'} />
  const { agentId: botId, threadId } = useContext(ChatFiles)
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
  const found = useHomeFiles({ botId, threadId, paths })
  const bots = useBots().data ?? []
  const mentions = z.safeParse(Addressed, message.metadata).data?.mentions
  const stage = useRef<Stage>(undefined)
  const born = useRef(Date.now())
  const progress = `${message.parts.length}:${thoughts.at(-1)?.text.length ?? 0}:${stored?.calls.map((call) => call.status).join(',') ?? ''}`
  const moved = useRef({ progress, at: startedAt ? Date.parse(startedAt) : born.current })
  if (moved.current.progress !== progress) moved.current = { progress, at: Date.now() }
  const next = stageOf({ step, spoke: blocks.length > 0 })
  const sure = next !== 'thinking' || Date.now() - born.current > STAGE_GRACE_MS
  const key = `${threadId}:${bot.id}`
  if (live && sure) stage.current = advance({ key, next })
  const finished = !live && (blocks.length > 0 || error !== undefined)
  useEffect(() => { if (finished) forget(key) }, [finished, key])
  const shownStep = stage.current === 'thinking' && stageOf({ step, spoke: false }) !== 'thinking' ? undefined : step
  const tokens = live ? undefined : z.safeParse(Used, message.metadata).data?.tokens
  const handed = z.safeParse(Handed, message.metadata).data?.to.filter((id) => id !== bot.id) ?? []
  const waiting = live && !blocks.length
  const running = stored && splitLive({ work: stored, live }).running
  const carded = new Set(message.parts.flatMap((part) => part.type === 'data-artifact' && typeof (part.data as { id?: unknown }).id === 'string' ? [(part.data as { id: string }).id] : []))
  const linked = linkedArtifacts(blocks.map((block) => block.type === 'text' ? block.text : '').join('\n')).filter((id) => !carded.has(id))
  const typed = blocks.reduce((sum, block) => sum + (block.type === 'text' ? block.text.length : 0), 0)
  const [pausedAt, setPausedAt] = useState(-1)
  const paused = pausedAt === typed
  useEffect(() => {
    if (!live || !typed) {
      if (pausedAt !== -1) setPausedAt(-1)
      return
    }
    const timer = setTimeout(() => setPausedAt(typed), 3000)
    return () => clearTimeout(timer)
  }, [typed, live])
  const presence = usePresence(waiting ? liveThread : undefined).agent
  const { description, inline } = liveActivity({
    step: shownStep, thought, presence: liveThread ? presence : undefined, botId: bot.id,
    running: waiting && !stopping && shownStep !== WAITING ? running : undefined,
  })
  const stopButton = stop && <StopButton name={name} onStop={stop} />
  const doing = shownStep === WAITING ? <span className="shimmer truncate">Waiting</span>
    : <WorkStatus description={description} from={moved.current.at} busy={!!(shownStep || running)} />
  const statusLine = <span className={STATUS_LINE}>{doing}{stopButton}</span>
  const header = named && <div className={cn(SYSTEM, 'justify-center')}>Message from <span className={cn('inline-flex items-center gap-1 font-medium text-body', live && 'talking')}>{face(16)}{name}</span></div>
  // Keep a pause in the gap below the reply. Even an invisible flex child
  // changes the measured row height and pulls a pinned chat down on finish.
  const working = live && paused && blocks.length > 0 && !running && <span role="status" className="pointer-events-none absolute top-full right-0 left-[38px] truncate text-xs/4 text-mute"><span className="shimmer">{shownStep && shownStep !== WAITING ? shownStep : 'Working'}</span></span>
  if (!live && error === 'Stopped.' && !message.parts.some((part) => part.type !== 'step-start')) return <StoppedLine onRetry={onRetry} />
  return <>{header}<div data-reply={message.id} data-author={bot.id} className="relative grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5">
    <Tooltip label={name} side="bottom"><span className={cn('-mt-1 grid size-7 shrink-0 place-items-center', live && !blocks.length && 'talking')}>{face(coder ? 22 : 28)}</span></Tooltip>
    <CopyMenu text={textOf(message)}><div className="flex min-w-0 flex-col gap-2 rounded-xl transition-[scale,box-shadow,background-color] pointer-coarse:select-none data-popup-open:-ml-2 data-popup-open:bg-card data-popup-open:pl-2 data-popup-open:pb-1.5 data-popup-open:shadow-menu">
      {thoughts.length > 0 && !(waiting && thoughts.at(-1)?.state === 'streaming') && <Thoughts thoughts={thoughts} live={live} />}
      {earlier.map(({ text, at }) => <ReplyText key={`text-${at}`} live={false} found={found} text={withMentions({ text: bullets(media(text)), bots, mentions })} />)}
      {work && <WorkLine bot={bot} work={work} activity={inline ? { from: moved.current.at, stop: stopButton } : undefined} live={live} answered={blocks.length > 0} tokens={tokens} onRetry={onRetry} />}
      {waiting && !inline && <span role="status" className="flex min-w-0 items-center gap-2"><Orb state={running ? orbOf(running.tool) : 'solving'} size={20} label={name} />{statusLine}</span>}
      {blocks.map((block, index) => block.type === 'text'
        ? <ReplyText key={`text-${block.at}`} live={live && index === blocks.length - 1} found={found} text={withMentions({ text: live ? settled(bullets(media(block.text))) : bullets(media(block.text)), bots, mentions })} />
        : hasSpec && <MessageCard key="card" spec={spec} loading={live} />)}
      {ids.length > 0 && <asks.Cards bot={bot} ids={ids} />}
      {message.parts.map((part, index) => part.type === 'data-webhook-setup' && <WebhookSetupCard key={index} botId={botId} card={part.data} done={done} />)}
      {message.parts.map((part, index) => part.type === 'data-artifact' && <parts.Artifact key={index} botId={botId} threadId={threadId} data={part.data} />)}
      {!live && linked.map((id) => <parts.Artifact key={id} botId={botId} threadId={threadId} data={{ id }} />)}
      {message.parts.flatMap((part) => part.type === 'data-runs' ? part.data.map((run) => <RunCard key={run.id} botId={botId} threadId={threadId} leadId={bot.id} run={run} />) : [])}
      {message.parts.flatMap((part, index) => part.type === 'data-asked' ? part.data.map((each, at) => <AskedLine key={`${index}-${at}`} asked={each} helper={bots.find((bot) => bot.id === each.agentId)} botId={botId} threadId={threadId} />) : [])}
      {message.parts.flatMap((part, index) => part.type === 'data-notified' ? part.data.map((each, at) => <NotifiedRow key={`${index}-${at}`} notified={each} />) : [])}
      {!live && error === 'Stopped.' && <span role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-body phone:-mt-1.5 phone:text-base/[20px] phone:min-h-[34px] phone:[&>button]:-my-[5px]"><span className="min-w-0 flex-1">{error}</span>{onRetry && <RetryButton onRetry={onRetry} />}</span>}
      {!live && !!error && error !== 'Stopped.' && <ErrorLines botId={bot.id} error={shownError} onRetry={onRetry} />}
      {!live && <LearnedLines botId={bot.id} learned={z.safeParse(Learned, message.metadata).data?.learned} />}
    </div></CopyMenu>
    {working}
    {!!tokens && !work?.calls.length && !handed.length && <span className="pointer-events-none absolute top-full right-0 left-[38px] truncate text-xs/4 text-mute-2">{tokenLabel(tokens)}</span>}
  </div>{handed.length > 0 && !live && <HandoffLine from={bot} to={handed.flatMap((id) => bots.find((each) => each.id === id) ?? [])} />}</>
}

const Learned = z.object({ learned: z.object({ skills: z.array(z.string()), remembered: z.array(z.string()) }) })
const skillName = (path: string) => (path.split('/').at(-2) ?? path).replace(/\.md$/, '').replace(/[-_]+/g, ' ')

function LearnedLines({ botId, learned }: { botId: string; learned?: z.infer<typeof Learned>['learned'] }) {
  if (!learned) return null
  return <div className="flex flex-col gap-1 text-caption text-mute">
    {learned.skills.map((path) => <a key={path} href={botPath({ botId, dialog: 'skills' })} className="flex min-w-0 items-center gap-1.5 text-mute no-underline hover:text-ink"><I icon={SparklesIcon} size={13} className="shrink-0" /><span className="truncate">Learned a skill: <span className="font-medium text-ink">{skillName(path)}</span></span></a>)}
    {learned.remembered.map((entry) => <a key={entry} href={botPath({ botId, dialog: 'memory' })} className="flex min-w-0 items-center gap-1.5 text-mute no-underline hover:text-ink"><I icon={SparklesIcon} size={13} className="shrink-0" /><span className="truncate">Remembered: {entry}</span></a>)}
  </div>
}

const Strong = ({ children }: { children?: ReactNode }) => <strong>{children}</strong>
const REPLY_PARTS = { a: ChatLink, code: FileCode, pre: Code, input: TaskBox, table: ChatTable, img: ChatImage, strong: Strong }
export const USER_PARTS = { a: ChatLink, code: FileCode, table: ChatTable }
export const USER_EXTENSIONS = [...EXTENSIONS, tree({ name: 'file-names', change: fileNames() })]

const NO_HTML: NonNullable<StreamdownProps['rehypePlugins']> = []

const ReplyText = memo(function ReplyText({ text, found, live }: { text: string; found: Set<string> | undefined; live: boolean }) {
  const plugins = useMemo(() => found?.size ? [remarkGfm, linkHomeFiles(found), fileLines] : [remarkGfm, fileLines], [found])
  const extensions = useMemo(() => [...EXTENSIONS, ...found?.size ? [tree({ name: 'home-files', change: linkHomeFiles(found)() })] : [], tree({ name: 'file-lines', change: fileLines() })], [found])
  // Match Streamdown's inner wrapper so the same first/last block margins
  // apply to code fences, tables, and quotes after the stream finishes.
  // Keep the same video element when the final text replaces a streaming reply.
  if (!live || hasInlineVideo(text)) return <div className="msg-t text-base/[22px]"><div><Rendered text={text} extensions={extensions} components={REPLY_PARTS} /></div></div>
  return <div className="msg-t text-base/[22px]"><Streamdown prefix="sd" isAnimating animated={{ animation: 'fadeIn', duration: 220 }} remarkPlugins={plugins} rehypePlugins={NO_HTML} components={REPLY_PARTS}>{text}</Streamdown></div>
})

const Handed = z.object({ handoff: z.literal('done'), to: z.array(z.string()) })

function HandoffLine({ from, to }: { from: Bot; to: Bot[] }) {
  if (!to.length) return null
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const here = event.currentTarget
    const next = [...document.querySelectorAll(to.map((bot) => `[data-author="${bot.id}"]`).join(','))].find((each) => here.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING)
    next?.scrollIntoView({ block: 'center', behavior: instantMotion() ? 'instant' : 'smooth' })
  }
  return <Press onClick={open} className={cn(SYSTEM, 'mx-auto h-auto max-w-full px-2 py-0.5 font-normal hover:text-ink')}>
    <span className="flex shrink-0 items-center gap-1 font-medium text-body"><Face bot={from} size={16} />{from.name}</span><span className="truncate">handed off to</span>
    {to.map((bot, index) => <span key={bot.id} className="flex shrink-0 items-center gap-1">{index > 0 && <span>and</span>}<span className="flex items-center gap-1 font-medium text-body"><Face bot={bot} size={16} />{bot.name}</span></span>)}
    <span aria-hidden>›</span>
  </Press>
}

export function CopyMenu({ text, children }: { text: string; children: ReactElement }) {
  const touch = useMedia(TOUCH)
  const { copy, feedback } = useCopy()
  if (!touch || !text) return children
  return <><LongPressMenu cancelOnDrag menu={<DropdownMenuItem onClick={() => void copy(text)}><I icon={Copy01Icon} size={16} />Copy</DropdownMenuItem>}>{children}</LongPressMenu>{feedback}</>
}

type Block = { type: 'text'; text: string; at: number } | { type: 'card' }

const STEP_PARTS = new Set(['data-work', 'data-tool', 'data-calls'])

function stepAt(message: BotMessage): number {
  const at = message.parts.findIndex((part) => STEP_PARTS.has(part.type))
  return at < 0 ? 0 : at
}

function earlierText(message: BotMessage): { text: string; at: number }[] {
  return message.parts.slice(0, stepAt(message)).flatMap((part, at) => part.type === 'text' && part.text.trim() ? [{ text: part.text, at }] : [])
}

function blocksOf(message: BotMessage): Block[] {
  const blocks: Block[] = []
  const from = stepAt(message)
  message.parts.slice(from).forEach((part, index) => {
    if (part.type === 'data-spec' && !blocks.some((block) => block.type === 'card')) blocks.push({ type: 'card' })
    if (part.type === 'text' && part.text) blocks.push({ type: 'text', text: part.text, at: from + index })
  })
  return blocks
}

export function workOf(message: BotMessage): Work | undefined {
  const work = message.parts.filter((part) => part.type === 'data-work').at(-1)
  if (work) return work.data
  return legacyWork({ events: message.parts.flatMap((part) => part.type === 'data-tool' ? [part.data] : []), calls: message.parts.flatMap((part) => part.type === 'data-calls' ? part.data : []) })
}

function ChatLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (href?.startsWith('#@')) return <Mention text={Children.toArray(children).join('')} botId={href.slice(2) || undefined} />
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

export function changesOf(message: BotMessage): string[] {
  return message.parts.flatMap((part) => part.type === 'data-asks' ? part.data : [])
}

const uiMessages = new WeakMap<ChatMessage, BotMessage>()

export function uiMessageOf(message: ChatMessage): BotMessage {
  const known = uiMessages.get(message) ?? read(message)
  uiMessages.set(message, known)
  return known
}

export function read(message: ChatMessage): BotMessage {
  return { id: message.id, role: message.role, metadata: message.metadata, parts: message.parts.flatMap((part): BotPart[] => {
    const kind = part.type as PartKind
    switch (kind) {
      case 'text': return typeof part.text === 'string' ? [{ type: 'text', text: part.text }] : []
      case 'reasoning': return typeof part.text === 'string' ? [{ type: 'reasoning', text: part.text, state: part.state === 'streaming' ? 'streaming' : 'done', providerMetadata: z.safeParse(ThoughtMeta, part.providerMetadata).data }] : []
      case 'data-tool': return [{ type: 'data-tool', data: z.safeParse(ToolProgress, part.data).data ?? {} }]
      case 'data-work': return z.safeParse(Work, part.data).data ? [{ type: 'data-work', id: 'work', data: z.parse(Work, part.data) }] : []
      case 'data-calls': return [{ type: 'data-calls', data: z.safeParse(z.array(ChatCall), part.data).data ?? [] }]
      case 'data-asks': case 'data-changes': return [{ type: 'data-asks', data: z.safeParse(z.array(z.string()), part.data).data ?? [] }]
      case 'data-webhook-setup': return z.safeParse(WebhookSetup, part.data).data ? [{ type: 'data-webhook-setup', data: z.parse(WebhookSetup, part.data) }] : []
      case 'data-artifact': return [{ type: 'data-artifact', data: part.data }]
      case 'data-runs': return [{ type: 'data-runs', data: z.safeParse(z.array(StartedRun), part.data).data ?? [] }]
      case 'data-asked': return [{ type: 'data-asked', data: z.safeParse(z.array(Asked), part.data).data ?? [] }]
      case 'data-notified': return z.safeParse(Notified, part.data).data ? [{ type: 'data-notified', data: z.parse(Notified, part.data) }] : []
      case 'data-spec': return [{ type: 'data-spec', data: part.data as SpecDataPart }]
      case 'data-step': return [{ type: 'data-step', data: {} }]
      case 'file': return typeof part.url === 'string' && typeof part.mediaType === 'string' ? [{ type: 'file', url: part.url, mediaType: part.mediaType, filename: typeof part.filename === 'string' ? part.filename : undefined }] : []
      default: kind satisfies never
    }
    return []
  }) }
}

export function textOf(message: BotMessage) {
  return replyText(message.parts)
}

