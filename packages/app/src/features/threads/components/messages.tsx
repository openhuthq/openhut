import { lazyRetry } from '@/components/error-boundary'
import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode, type ComponentType, type MouseEvent } from 'react'
import * as z from 'zod/mini'
import { threadRoute } from '@/config/paths'
import type { UIMessage } from 'ai'
import Markdown, { type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { SpecDataPart } from '@json-render/core'
import { useJsonRenderMessage } from '@json-render/react'
import { AlertCircleIcon, ArrowUpRight01Icon, Copy01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { advance, forget, stageOf, type Stage } from '@/lib/stage'
import { ChatCall, fileInHome, ToolProgress, WAITING, Work, type ChatMessage, type TurnStatus } from '@openhut/common/threads/thread.ts'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'
import { Orb } from '@/components/orb'
import { PersonFace } from '@/components/custom/person-face'
import { useOwner } from '@/lib/queries/people'
import { personName } from '@/lib/format'
import { Face, nameColor } from '@/components/agent-face'
import { useAgents } from '@/lib/queries/agents'
import { agentPath } from '@/config/paths'
import { Addressed, mentionParts, withMentions, type Part } from '@/features/threads/members'
import { useHomeFiles, useThumb } from '@/features/threads/api/threads'
import { replyOf, replyText } from '@openhut/common/threads/reply.ts'
import { Notified, placeName, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { doneText, WebhookSetup, WebhookSetupCard } from '@/features/threads/components/webhook-setup-card'
import { homePathsIn, linkHomeFiles } from '@/features/threads/files'
import { agentRowHeight, errorParts, errorUnder, legacyWork, stillFailing, withoutCards, withoutRetry } from '@/features/threads/steps'
import { RetryButton, StopButton, WorkLine } from '@/features/threads/components/work'
import { MessageCard } from '@/features/threads/components/card'
import { bullets, media, settled } from '@/features/threads/markdown'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'
import { ICONS } from '@/components/icons'
import { AnsweringFaces, SeenBy, Since, STATUS_ROW, WorkStatus } from '@/features/threads/components/live'
import { CallText, webhookOf, WebhookMessage } from '@/features/threads/components/webhook-message'
import { callOf } from '@/lib/webhook-call'
import { CallCardMessage } from '@/components/call-card'
import { FileChip } from '@/features/threads/components/file-drop'
import { ImageViewer, ZoomImage } from '@/features/threads/components/image-viewer'

export type AgentMessage = UIMessage<unknown, { tool: ToolProgress; calls: ChatCall[]; work: Work; spec: SpecDataPart; asks: string[]; notified: Notified; 'webhook-setup': WebhookSetup; artifact: unknown; tasks: unknown; step: Record<string, never>; status: TurnStatus }>
type AgentPart = AgentMessage['parts'][number]

export const ChatFiles = createContext<{ agentId: string; threadId: string; save: (path: string) => void }>({ agentId: '', threadId: '', save: () => undefined })


const CodeBlock = lazyRetry(() => import('@/features/threads/components/code').then((module) => module.CodeBlock))

export type AskSlots = { Cards: ComponentType<{ agent: Agent; ids: string[] }>; Pending: ComponentType<{ agent: Agent; shown: Set<string> }> }

export const ChatAsks = createContext<AskSlots>({ Cards: () => null, Pending: () => null })

export const ChatParts = createContext<{ Artifact: ComponentType<{ agentId: string; threadId: string; data: unknown }>; Task: ComponentType<{ data: unknown }> }>({ Artifact: () => null, Task: () => null })

function NotifiedRow({ notified }: { notified: Notified[number] }) {
  return <span className="inline-flex items-center gap-1.5 text-[12.5px] text-mute" title={notified.text}><PlaceIcon platform={notified.place.platform} size={12} />Posted in {placeName(notified.place)}</span>
}

export function Day({ iso }: { iso: string }) {
  const date = new Date(iso)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000)
  const label = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' })
  return <div className="flex items-center gap-3 text-[11.5px] text-mute-2"><span className="h-px flex-1 bg-hair" />{label}<span className="h-px flex-1 bg-hair" /></div>
}

export function Message({ agent, thread, message, said, seen, live, step, failure, onRetry, onStop }: { agent: Agent; thread: SourcedThread; message: AgentMessage; said: (text: string) => boolean; seen: boolean; live: boolean; step?: string; failure?: string; onRetry?: () => unknown; onStop?: (agentId: string) => void }) {
  const agents = useAgents().data
  const webhook = webhookOf(message.metadata)
  if (webhook && !callOf(message.metadata) && message.role === 'user') return <WebhookMessage webhook={webhook} at={thread.createdAt} />
  if (message.role === 'user') return <UserMessage message={message} seen={seen ? thread.id : undefined} />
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
  const shown = onRetry ? hint : withoutRetry(hint)
  return <span role="alert" className="flex flex-col text-[14px]/[20px] text-body phone:-mt-1.5 phone:text-[15px]/[20px]">
    <span className="flex items-start gap-2"><I icon={AlertCircleIcon} size={15} className="mt-[3px] shrink-0 text-fail" /><span className="min-w-0 flex-1">{head}</span></span>
    {(shown || onRetry) && <span className="flex min-h-[34px] items-center gap-2 pl-[23px] text-mute">
      <span className="min-w-0 flex-1 truncate">{shown.split(/(Setup)/).map((part, index) => part === 'Setup' ? <a key={index} href={`${agentPath({ agentId, dialog: 'setup', detail: 'general' })}#start`} className="text-hue-blue no-underline">Setup</a> : part)}</span>
      {onRetry && <RetryButton onRetry={onRetry} />}
    </span>}
  </span>
}

function MovedLine({ agentId, threadId, text }: { agentId: string; threadId: string; text: string }) {
  return <div className="flex justify-center text-[13px]/[18px] text-body">
    <a href={threadRoute({ agentId, threadId })} className="max-w-full truncate text-body no-underline hover:text-ink">{text || 'Moved to a new thread'} ›</a>
  </div>
}

export function JoinedLine({ name }: { name: string }) {
  return <div className="flex justify-center text-[11.5px] text-mute-2">{name} joined</div>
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
  const ids = changesOf(message)
  const stored = workOf(message)
  const work = stored && withoutCards(stored)
  const error = failure ?? (failed ? textOf(message) : errorUnder({ work, answered: blocks.length > 0 }) ?? (message.parts.some((part) => part.type !== 'step-start') ? undefined : 'Stopped.'))
  const shownError = error !== undefined && error !== 'Stopped.' && again ? stillFailing(error) : error ?? ''
  const { spec, hasSpec } = useJsonRenderMessage(message.parts)
  const paths = live ? [] : homePathsIn(blocks.flatMap((block) => block.type === 'text' ? [block.text] : []).join('\n'))
  const found = useHomeFiles({ agentId, threadId, paths })
  const plugins = found?.size ? [remarkGfm, linkHomeFiles(found)] : [remarkGfm]
  const agents = useAgents().data ?? []
  const mentions = z.safeParse(Addressed, message.metadata).data?.mentions
  const stage = useRef<Stage>(undefined)
  const born = useRef(Date.now())
  const next = stageOf({ step, spoke: blocks.length > 0 })
  const sure = next !== 'thinking' || Date.now() - born.current > STAGE_GRACE_MS
  const key = `${threadId}:${agent.id}`
  if (live && sure) stage.current = advance({ key, next })
  const finished = !live && (blocks.length > 0 || error !== undefined)
  useEffect(() => { if (finished) forget(key) }, [finished, key])
  const shownStep = stage.current === 'thinking' && stageOf({ step, spoke: false }) !== 'thinking' ? undefined : step
  const thinking = live && !blocks.length && !shownStep && !work?.calls.some((call) => call.status === 'running')
  const handed = z.safeParse(Handed, message.metadata).data?.to.filter((id) => id !== agent.id) ?? []
  return <><div data-reply={message.id} data-author={agent.id} className={cn('grid items-end', named ? 'grid-cols-[24px_minmax(0,1fr)] gap-2' : 'grid-cols-[minmax(0,1fr)]')}>
    {named && <span className={cn('relative mb-0.5 h-fit', live && 'talking')}><Face agent={agent} size={24} />{live && liveThread && <span className="absolute -right-1 -bottom-1"><AnsweringFaces threadId={liveThread} badge /></span>}</span>}
    <CopyMenu text={textOf(message)}><div className={cn(agentRowHeight({ named, answered: blocks.length > 0 || !!work }), 'flex min-w-0 flex-col gap-2 rounded-xl transition-[scale,box-shadow,background-color] pointer-coarse:select-none data-popup-open:-ml-2 data-popup-open:bg-card data-popup-open:pl-2 data-popup-open:pb-1.5 data-popup-open:shadow-menu')}>
      {named && <span className="pl-3 text-[13px]/[18px] font-medium" style={{ color: nameColor(agent) }}>{agent.name}</span>}
      {work && <WorkLine agent={agent} work={work} notes={replyOf(message.parts).notes} live={live} answered={blocks.length > 0} onRetry={onRetry} />}
      {shownStep && !work && <span className={STATUS_ROW} role="status">{!blocks.length && <Orb state="connecting" className="-mx-[3px]" />}<span className="min-w-0 flex-1 truncate text-body phone:whitespace-normal">{shownStep === WAITING ? 'Waiting…' : <Patient step={shownStep} />}</span>{live && !blocks.length && <Since from={startedAt ? Date.parse(startedAt) : born.current} />}{live && stop && <StopButton name={agent.name} onStop={stop} />}</span>}
      {blocks.map((block, index) => block.type === 'text'
        ? <div key={index} className={cn('msg-t max-w-[78%] self-start rounded-[12px_12px_12px_4px] bg-soft px-3 py-[7px] dark:bg-[color-mix(in_oklch,var(--ink)_4%,transparent)] [&_[data-chip]]:bg-card phone:max-w-[88%]', live && index === blocks.length - 1 && 'caret')}><Markdown remarkPlugins={plugins} components={{ a: ChatLink, code: FileCode, pre: Code, input: TaskBox, table: WideTable, img: ChatImage }}>{withMentions({ text: live ? settled(bullets(media(block.text))) : bullets(media(block.text)), agents, mentions })}</Markdown></div>
        : hasSpec && <MessageCard key={index} spec={spec} loading={live} />)}
      {ids.length > 0 && <asks.Cards agent={agent} ids={ids} />}
      {message.parts.map((part, index) => part.type === 'data-webhook-setup' && <WebhookSetupCard key={index} agentId={agentId} card={part.data} done={said?.(doneText(part.data)) ?? false} />)}
      {message.parts.map((part, index) => part.type === 'data-artifact' && <parts.Artifact key={index} agentId={agentId} threadId={threadId} data={part.data} />)}
      {message.parts.map((part, index) => part.type === 'data-tasks' && <parts.Task key={index} data={part.data} />)}
      {message.parts.flatMap((part, index) => part.type === 'data-notified' ? part.data.map((each, at) => <NotifiedRow key={`${index}-${at}`} notified={each} />) : [])}
      {thinking && (liveThread ? <span className="flex min-w-0 items-center gap-2"><WorkStatus threadId={liveThread} name={agent.name} from={startedAt ? Date.parse(startedAt) : born.current} />{stop && <StopButton name={agent.name} onStop={stop} />}</span> : <Orb state="solving" label="Thinking" className="mt-1" />)}
      {!live && error === 'Stopped.' && <span role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[14px]/[20px] text-body phone:-mt-1.5 phone:text-[15px]/[20px] phone:min-h-[34px] phone:[&>button]:-my-[5px]"><span className="min-w-0 flex-1">{error}</span>{onRetry && <RetryButton onRetry={onRetry} />}</span>}
      {!live && error !== undefined && error !== 'Stopped.' && <ErrorLines agentId={agent.id} error={shownError} onRetry={onRetry} />}
    </div></CopyMenu>
  </div>{handed.length > 0 && !live && <HandoffLine from={agent} to={handed.flatMap((id) => agents.find((each) => each.id === id) ?? [])} />}</>
}

const Handed = z.object({ handoff: z.literal('done'), to: z.array(z.string()) })

function HandoffLine({ from, to }: { from: Agent; to: Agent[] }) {
  if (!to.length) return null
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const here = event.currentTarget
    const next = [...document.querySelectorAll(to.map((agent) => `[data-author="${agent.id}"]`).join(','))].find((each) => here.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING)
    next?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  return <Button type="button" variant="bare" onClick={open} className="mx-auto flex h-auto max-w-full items-center gap-1.5 px-2 py-0.5 text-[13px]/[18px] font-normal text-body hover:text-ink">
    <span className="truncate">{from.name} handed off to</span>
    {to.map((agent, index) => <span key={agent.id} className="flex shrink-0 items-center gap-1">{index > 0 && <span>and</span>}<Face agent={agent} size={16} />{agent.name}</span>)}
    <span aria-hidden>›</span>
  </Button>
}

const PATIENT_MS = 20_000

function Patient({ step }: { step: string }) {
  const since = useRef(Date.now())
  const [, tick] = useState(0)
  const starting = step.startsWith('Starting')
  useEffect(() => {
    if (!starting) return
    const timer = setTimeout(() => tick(1), Math.max(0, PATIENT_MS - (Date.now() - since.current)))
    return () => clearTimeout(timer)
  }, [starting])
  return starting && Date.now() - since.current >= PATIENT_MS ? `${step} (can take a minute)` : step
}

export const Authored = z.object({ author: z.string() })

function UserMessage({ message, seen }: { message: AgentMessage; seen?: string }) {
  const text = textOf(message)
  const files = message.parts.flatMap((part) => part.type === 'file' ? [part] : [])
  const author = z.safeParse(Authored, message.metadata).data?.author
  const call = callOf(message.metadata)
  const agents = useAgents().data ?? []
  const body = call ? <CallText label={call.label} text={text} /> : <Chipped parts={mentionParts({ text, agents, mentions: z.safeParse(Addressed, message.metadata).data?.mentions })} />
  const me = useOwner()
  if (author && me && author !== me) return <div className="flex gap-3">
    <PersonFace name={personName(author)} email={author} size={28} />
    <span className="grid min-w-0 gap-1"><span className="text-[13px] text-body">{personName(author)}</span>
      {files.length > 0 && <span className="flex flex-wrap gap-1.5">{files.map((file) => <SentFile key={file.url} name={file.filename ?? nameOf(file.url)} path={file.url} mediaType={file.mediaType} />)}</span>}
      {call?.card && <CallCardMessage call={call} card={call.card} name={author} text={text} />}
      {text && !call?.card && <CopyMenu text={text}><span className="max-w-[420px] rounded-[12px_12px_12px_4px] bg-soft px-3 py-[7px] [&_[data-chip]]:bg-card text-[14px]/[1.5] [overflow-wrap:anywhere] whitespace-pre-wrap text-ink pointer-coarse:select-none">{body}</span></CopyMenu>}
    </span>
  </div>
  return <div className="flex flex-col items-end gap-1.5">
    {files.length > 0 && <div className="flex max-w-[78%] flex-wrap justify-end gap-1.5">{files.map((file) => <SentFile key={file.url} name={file.filename ?? nameOf(file.url)} path={file.url} mediaType={file.mediaType} />)}</div>}
    {text && <CopyMenu text={text}><div className="max-w-[78%] rounded-[12px_12px_4px_12px] bg-primary px-3 py-[7px] text-[14px]/[1.5] [overflow-wrap:anywhere] whitespace-pre-wrap text-primary-foreground transition-[scale,box-shadow] origin-bottom-right data-popup-open:scale-[1.03] data-popup-open:shadow-menu dark:bg-[color-mix(in_oklch,var(--ink)_18%,transparent)] dark:text-ink [&_[data-chip]]:bg-[color-mix(in_oklch,var(--card)_18%,transparent)] [&_[data-chip]]:text-inherit pointer-coarse:select-none">{body}</div></CopyMenu>}
    {seen && <SeenBy threadId={seen} />}
  </div>
}

const CHIP = 'rounded-md bg-soft px-1.5 py-px font-medium whitespace-nowrap text-ink no-underline'

function Chip({ agentId, children }: { agentId?: string; children?: ReactNode }) {
  if (agentId) return <a data-chip href={agentPath({ agentId })} className={cn(CHIP, 'hover:bg-mid')}>{children}</a>
  return <span data-chip className={CHIP}>{children}</span>
}

function Chipped({ parts }: { parts: Part[] }) {
  return parts.map((part, index) => typeof part === 'string' ? part : <Chip key={index} agentId={part.agentId}>{part.chip}</Chip>)
}

function CopyMenu({ text, children }: { text: string; children: ReactElement }) {
  const touch = useMedia(TOUCH)
  if (!touch || !text) return children
  return <LongPressMenu menu={<DropdownMenuItem onClick={() => void copyText(text).then((copied) => { if (copied) toast('Copied') })}><I icon={Copy01Icon} size={16} />Copy</DropdownMenuItem>}>{children}</LongPressMenu>
}

function SentFile({ name, path, mediaType }: { name: string; path: string; mediaType: string }) {
  const { agentId, threadId, save } = useContext(ChatFiles)
  const thumb = useThumb({ agentId, threadId, path, mediaType })
  const [open, setOpen] = useState(false)
  return <>
    <FileChip name={name} image={mediaType.startsWith('image/')} thumb={thumb} onOpen={() => thumb ? setOpen(true) : save(path)} />
    {open && thumb && <ImageViewer src={thumb} name={name} onClose={() => setOpen(false)} />}
  </>
}

function FileCode({ children, className }: { children?: ReactNode; className?: string }) {
  const path = typeof children === 'string' ? homeFile(children) : undefined
  if (path) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  return <code className={className}>{children}</code>
}

function WideTable({ children }: { children?: ReactNode }) {
  return <div className="table-scroll"><table>{children}</table></div>
}

function TaskBox({ checked }: { checked?: boolean }) {
  return <span className={cn('task-box', checked && 'done')} role="img" aria-label={checked ? 'Done' : 'Not done'}>{checked && ICONS.check}</span>
}

const MEDIA_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

function ChatImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const path = typeof src === 'string' ? homeFile(src) : undefined
  if (!path) return typeof src === 'string' ? <ZoomImage src={src} name={alt ?? nameOf(src)} className="max-w-[520px]" /> : null
  return <HomeImage path={path} />
}

function HomeImage({ path }: { path: string }) {
  const { agentId, threadId, save } = useContext(ChatFiles)
  const thumb = useThumb({ agentId, threadId, path, mediaType: mediaTypeOf(path) })
  if (!thumb) return <FileChip name={nameOf(path)} image onOpen={() => save(path)} />
  return <ZoomImage src={thumb} name={nameOf(path)} className="max-w-[520px] border border-hair" />
}

function mediaTypeOf(path: string) {
  return MEDIA_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? ''
}

function homeFile(text: string) {
  const path = text.trim()
  return !path.includes('\n') && /\.[A-Za-z0-9]{1,10}$/.test(path) && fileInHome(path) !== undefined ? path : undefined
}

function nameOf(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

type Block = { type: 'text'; text: string } | { type: 'card' }

function blocksOf(message: AgentMessage): Block[] {
  const blocks: Block[] = []
  for (const part of replyOf(message.parts).reply) {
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

export function ChatMarkdown({ text }: { text: string }) {
  return <div className="msg-t doc"><Markdown remarkPlugins={[remarkGfm]} components={{ a: OutLink, pre: Code, input: TaskBox, table: WideTable }}>{bullets(text)}</Markdown></div>
}

function OutLink({ href, children }: { href?: string; children?: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>
}

export function ChatLink({ href, children }: { href?: string; children?: ReactNode }) {
  const { save } = useContext(ChatFiles)
  if (href?.startsWith('#@')) return <Chip agentId={href.slice(2) || undefined}>{children}</Chip>
  const path = href === undefined ? undefined : homeFile(href)
  if (path) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  const bare = href !== undefined && children === href && /^https?:\/\//.test(href)
  return <a href={href} target="_blank" rel="noreferrer">{bare ? shortUrl(href) : children}{bare && <I icon={ArrowUpRight01Icon} size={12} className="ml-0.5 inline align-[-1px] text-mute" />}</a>
}

function shortUrl(href: string) {
  const short = href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
  return short.length > 40 ? `${short.slice(0, 38)}…` : short
}

export function changesOf(message: AgentMessage): string[] {
  return message.parts.flatMap((part) => part.type === 'data-asks' ? part.data : [])
}

export function uiMessageOf(message: ChatMessage): AgentMessage {
  return { id: message.id, role: message.role, metadata: message.metadata, parts: message.parts.flatMap((part): AgentPart[] => {
    if (part.type === 'text' && typeof part.text === 'string') return [{ type: 'text', text: part.text }]
    if (part.type === 'data-tool') return [{ type: 'data-tool', data: z.safeParse(ToolProgress, part.data).data ?? {} }]
    if (part.type === 'data-work') return z.safeParse(Work, part.data).data ? [{ type: 'data-work', id: 'work', data: z.parse(Work, part.data) }] : []
    if (part.type === 'data-calls') return [{ type: 'data-calls', data: z.safeParse(z.array(ChatCall), part.data).data ?? [] }]
    if (part.type === 'data-asks' || part.type === 'data-changes') return [{ type: 'data-asks', data: z.safeParse(z.array(z.string()), part.data).data ?? [] }]
    if (part.type === 'data-webhook-setup') return z.safeParse(WebhookSetup, part.data).data ? [{ type: 'data-webhook-setup', data: z.parse(WebhookSetup, part.data) }] : []
    if (part.type === 'data-artifact') return [{ type: 'data-artifact', data: part.data }]
    if (part.type === 'data-tasks') return [{ type: 'data-tasks', data: part.data }]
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

function Code({ node, children }: ExtraProps & { children?: ReactNode }) {
  return <Suspense fallback={<pre>{children}</pre>}><CodeBlock node={node} /></Suspense>
}
