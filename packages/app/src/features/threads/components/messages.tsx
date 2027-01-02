import type { OpenTable } from '../table'
import { failureParts } from '@openhut/common/threads/failure.ts'
import { linkedPage, linkedPages, pageCards, withoutPageLines } from '@openhut/common/threads/page-links.ts'
import { type RunSpan, activityRuns, endedStopped, executionError, stillReads, workedOn } from '@openhut/common/threads/activity.ts'
import { sentAt } from '@openhut/common/threads/days.ts'
import { AFTER_WORDS_MS, afterWords, agentLink, readingNow, replyList, staysVisible, waitingOnAgents } from '@openhut/common/threads/list.ts'
import { Children, createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type ComponentType } from 'react'
import * as z from 'zod/mini'
import type { UIMessage } from 'ai'
import type { SpecDataPart } from '@json-render/core'
import { useJsonRenderMessage } from '@json-render/react'
import { AlertCircleIcon, ArrowTurnBackwardIcon, Copy01Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { ChatCall, fileInHome, homePathsIn, ToolProgress, Work, type ChatMessage, type PartKind, type StepUse, type TurnStatus } from '@openhut/common/threads/thread.ts'
import { Press } from '@/components/ui/button'
import { DropdownMenuItem, LongPressMenu } from '@/components/ui/dropdown-menu'
import { I } from '@/components/ui/icon'
import { useReply } from '@/features/threads/components/reply'
import { MentionChip } from '@/features/threads/components/mention-layer'
import { Face } from '@/components/bot-face'
import { Tooltip } from '@/components/ui/tooltip'
import { useAsks } from '@/db/asks'
import { skillTitle } from '@/lib/format'
import type { PendingProps } from '@/lib/asks'
import { useBots } from '@/db/bots'
import { useMe } from '@/db/people'
import { botPath } from '@/config/paths'
import { Addressed, withMentions } from '@/features/threads/members'
import { useHomeFiles } from '@/features/threads/api/threads'
import { withoutTags } from '@openhut/common/threads/tags.ts'
import { asidesOf, flowOf, isCut, reasonAt, replyText, STARTING, stoppedText, turnsOf, WAITING, WORK, writingAt } from '@openhut/common/threads/reply.ts'
import { Notified, placeName, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { WebhookSetup, WebhookSetupCard } from '@/features/threads/components/webhook-setup-card'
import { carriedOnce, fileLines, fileNames, filesNamedIn, linkedFile, linkHomeFiles, mediaTypeOf, playable, type Shows } from '@/features/threads/files'
import { CUT_OFF, endedWork, legacyWork, usedBy, withoutCards } from '@/features/threads/steps'
import { TaskSteps } from '@/features/threads/components/details'
import { ActiveAgents, ChatRuns, useRuns } from '@/features/threads/components/run-line'
import { stopThread } from '@/features/threads/api/threads'
import { toast } from 'sonner'
import { anyOpen, Chevron, PauseFollow, RetryButton, StopButton, useOpened, WorkHead } from '@/features/threads/components/work'
import { RunOpens, WorkList } from '@/features/threads/components/work-list'
import { Orb } from '@/features/threads/components/orb'
import { MessageCard } from '@/features/threads/components/card'
import { bullets, media } from '@/lib/markdown'
import { useCopy } from '@/components/copy-button'
import { copyMarkdown, copyText } from '@/lib/clipboard'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { closed } from '@openhut/common/threads/streaming-text.ts'
import { cn } from '@/lib/utils'
import { CODER_LOOK, CODERS } from '@openhut/common/bots/bot.ts'
import { CheckReport, StartedRun } from '@openhut/common/threads/delegation.ts'
import { CheckCard } from '@/features/threads/components/check-card'
import { Code, EXTENSIONS, Md, OutLink, Rendered, SIDES, TaskBox, tree, wordsIn } from '@/components/markdown'
import { usePresence } from '@/db/presence'
import { Peek, WorkingFace } from '@/features/threads/components/live'
import { webhookOf, WebhookMessage } from '@/features/threads/components/webhook-message'
import { callOf } from '@/lib/webhook-call'
import { SentFile, FileCode, OutMedia, ChatImage, nameOf, ChatTable } from '@/features/threads/components/chat-files'
import { UserMessage } from '@/features/threads/components/user-message'
import { beganAt, firstOf, isSaved } from '@/features/threads/rows'
import { useLasting } from '@/features/threads/use-lasting'
import { usePaced } from '@/features/threads/use-paced'

export type BotMessage = UIMessage<unknown, { tool: ToolProgress; calls: ChatCall[]; work: Work; spec: SpecDataPart; asks: string[]; notified: Notified; 'webhook-setup': WebhookSetup; artifact: unknown; tasks: unknown; runs: StartedRun[]; checks: CheckReport[]; step: { after?: unknown }; read: { id?: unknown; after?: unknown }; status: TurnStatus }>
type BotPart = BotMessage['parts'][number]

export const ChatFiles = createContext<{ agentId: string; threadId: string; messageId?: string }>({ agentId: '', threadId: '' })

export const ShownFiles = createContext<Shows>(() => true)

export type AskSlots = { Cards: ComponentType<{ bot: Bot; ids: string[] }>; Pending: ComponentType<PendingProps> }

export const ChatAsks = createContext<AskSlots>({ Cards: () => null, Pending: () => null })

export const ChatParts = createContext<{ keepTable?: (opened: OpenTable) => void; Artifact: ComponentType<{ botId: string; threadId: string; data: unknown }>; ArtifactName: ComponentType<{ id: string; href: string; fallback: ReactNode }> }>({ Artifact: () => null, ArtifactName: () => null })

const idOf = (data: unknown): string | undefined => {
  const id = (data as { id?: unknown } | null)?.id
  return typeof id === 'string' ? id : undefined
}

// A card that asks to publish an app already shows the app.
function NotAsked({ botId, ids, artifact, children }: { botId: string; ids: string[]; artifact?: string; children: ReactNode }) {
  const asked = useAsks(botId).data?.some((ask) => ids.includes(ask.id) && ask.input.artifactId === artifact)
  return ids.length && asked ? null : children
}

function NotifiedRow({ notified }: { notified: Notified }) {
  return <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-mute">Posted in{notified.map(({ place, text }, index) => <span key={index} title={text} className="inline-flex min-w-0 items-center gap-1"><PlaceIcon platform={place.platform} size={14} /><span className="font-medium text-body">{placeName(place)}</span></span>)}</span>
}

export const Day = ({ label }: { label: string }) => <div className="flex items-center gap-3 text-xs text-mute"><span className="h-px flex-1 bg-hair" />{label}<span className="h-px flex-1 bg-hair" /></div>

export const Message = memo(function Message({ bot, thread, continued, message, done = false, last, seen, later, entering = false, live, step, failure, onRetry, onStop, elsewhere, pagesBefore, unread, jobs, doing, use, since }: { jobs?: SourcedThread[]; doing?: string; use?: StepUse; since?: string; last?: boolean; elsewhere?: string; pagesBefore?: string; unread?: boolean; bot: Bot; thread: SourcedThread; continued?: boolean; message: BotMessage; done?: boolean; seen: boolean; later?: string; entering?: boolean; live: boolean; step?: string; failure?: string; onRetry?: (message: BotMessage) => unknown; onStop?: (botId: string) => void }) {
  const bots = useBots().data
  const around = useContext(ChatFiles)
  const { fileThreadId } = (message.metadata ?? {}) as { fileThreadId?: unknown }
  const threadId = typeof fileThreadId === 'string' ? fileThreadId : around.threadId
  const files = useMemo(() => ({ agentId: around.agentId, threadId, messageId: isSaved(message.id) ? message.id : undefined }), [around.agentId, threadId, message.id])
  const webhook = webhookOf(message.metadata)
  if (webhook && !callOf(message.metadata)?.card && message.role === 'user') return <WebhookMessage webhook={webhook} at={isSaved(message.id) ? sentAt(message.id) : Date.now()} />
  if (message.role === 'user') return <UserMessage message={message} seen={seen ? thread.id : undefined} later={later} entering={entering} />
  const author = z.safeParse(Addressed, message.metadata).data?.agentId ?? thread.lead
  const other = author === bot.id ? undefined : bots?.find((each) => each.id === author)
  const startedAt = since ?? thread.turns.find((turn) => turn.agentId === author && turn.state === 'running')?.startedAt
  const reply = <BotReply jobs={jobs} doing={doing} last={last} elsewhere={elsewhere} pagesBefore={pagesBefore} unread={unread} continued={continued} inTask={!!thread.root || !!thread.parentId} bot={other ?? bot} named={!faceless({ thread, bot }) || !!other} threadId={thread.id} startedAt={startedAt} message={message} done={done} live={live} step={step} use={use} failure={failure} onRetry={onRetry && (() => onRetry(message))} onStop={onStop && (() => onStop(author))} />
  return <ChatFiles value={files}>{reply}</ChatFiles>
})

function ErrorLines({ botId, error, onRetry }: { botId: string; error: string; onRetry?: () => unknown }) {
  const to = { providers: '/settings/models', bot: botPath({ botId, dialog: 'setup', detail: 'general' }) }
  return <span role="alert" className="flex min-h-5 items-start gap-2 text-sm text-body">
    <I icon={AlertCircleIcon} size={15} className="mt-[3px] shrink-0 text-fail" />
    <span className="min-w-0 wrap-anywhere">{failureParts(error).map((part, index) => part.to ? <a key={index} href={to[part.to]} className="text-hue-blue no-underline">{part.text}</a> : part.text)}</span>
    {onRetry && <span className="-my-1 shrink-0"><RetryButton onRetry={onRetry} /></span>}
  </span>
}

export function StoppedLine({ onRetry, main, unread, by }: { main?: boolean; unread?: boolean; by?: unknown; onRetry?: () => unknown }) {
  const me = useMe().data?.user
  const stopped = stoppedText({ by, me })
  return <span role="status" className={cn('flex min-h-6 items-center text-sm text-mute', !main && 'pl-[38px]')}><span className="flex min-w-0 items-center gap-2">{unread ? 'Not answered' : stopped}{onRetry && <RetryButton onRetry={onRetry} />}</span></span>
}

// A bot's own chat and its tasks have one speaker, so replies, cards and lines start at the edge.
export const faceless = ({ thread, bot }: { thread: SourcedThread; bot: Bot }): boolean => thread.id === bot.id || !!thread.savedChat || !!thread.root || !!thread.parentId

// What a job did is one fold, so its own replies don't fold again in it.
export const Unfolded = createContext(false)

const NO_JOBS: SourcedThread[] = []
const ByCoder = z.object({ coder: z.enum(CODERS), working: z.optional(z.boolean()) })

export function BotReply({ jobs = NO_JOBS, doing, last, elsewhere = '', pagesBefore = '', unread, bot, continued, inTask, named = false, threadId: liveThread, startedAt, step: given, use, message, done = false, live: turning, failure, onRetry, onStop }: { jobs?: SourcedThread[]; doing?: string; last?: boolean; elsewhere?: string; pagesBefore?: string; unread?: boolean; bot: Bot; continued?: boolean; inTask?: boolean; named?: boolean; threadId?: string; startedAt?: string; step?: string; use?: StepUse; message: BotMessage; done?: boolean; live: boolean; failure?: string; onRetry?: () => unknown; onStop?: () => void }) {
  const coder = z.safeParse(ByCoder, message.metadata).data
  const live = turning || coder?.working === true
  const name = coder ? CODER_LOOK[coder.coder].name : bot.name
  const within = useContext(Unfolded)
  const watched = useRef(live)
  if (live) watched.current = true
  const spans = useContext(ChatRuns).get(message.id)
  const runs = useRuns({ botId: bot.id, runs: activityRuns([message]), spans, fresh: watched.current })
  const working = runs.filter((run) => run.going)
  const halted = endedStopped({ runs, turns: turnsOf(message) })
  // A reply isn't done while Claude Code or Codex still works for it, or the bot reads what they did.
  const going = !live && (working.length > 0 || stillReads({ doing, runs, stopped: metaOf(message).stopped }))
  const { agentId: botId, threadId } = useContext(ChatFiles)
  const asks = useContext(ChatAsks)
  const parts = useContext(ChatParts)
  const [stopping, setStopping] = useState(false)
  const [stoppingRuns, setStoppingRuns] = useState(false)
  // A reply an answer joined keeps what was opened in it.
  const own = firstOf(message)
  const [chosen, setChosen] = useOpened(own)
  const pause = useContext(PauseFollow)
  // A reply cut in two at a message keeps one name for its steps.
  const whole = own.replace(/^\d+-/, '')
  // Steps opened while the bot works keep the reply open once it's done.
  const hears = useRef<(opens: boolean) => void>(undefined)
  hears.current = (opens) => { pause?.(opens); if (live || going) setChosen(anyOpen(whole, list) || undefined) }
  const onOpened = useCallback((opens: boolean) => hears.current?.(opens), [])
  const wanted = stopping ? 'Stopping…' : given
  const step = live ? wanted : undefined
  const waits = step === WAITING
  const stop = onStop && !stopping ? () => { setStopping(true); void Promise.resolve(onStop()).finally(() => setTimeout(() => setStopping(false), 2000)) } : undefined
  const { failed = false, stopped, stoppedBy, carriesOn, missing, unfolded, from } = metaOf(message)
  const written = failed || failure ? { ...message, parts: message.parts.slice(0, reasonAt(message.parts)) } : message
  const stored = workOf(message)
  const steps = stored && (live ? stored : endedWork({ work: stored, carriesOn, stopped }))
  const work = steps && withoutCards(steps)
  const error = failure ?? endOf({ message, work })
  const folds = !within && !live && !going && !unfolded && (!!work?.calls.length || runs.length > 0 || jobs.length > 0 || message.parts.some((part) => part.type === 'reasoning' && !!part.text.trim()))
  const canFoldAgents = !within && runs.length > 0 && (going || (live && !waits))
  const open = canFoldAgents ? chosen !== false : !folds || (chosen ?? ((!!error || halted) && !!last))
  const asides = folds ? asidesOf(message) : new Set<number>()
  const begins = stepAt(written)
  const all = blocksOf(written)
  const blocks = all.filter(({ at }) => at >= begins && !asides.has(at))
  const ids = changesOf(message).filter((id) => !elsewhere.split(' ').includes(id))
  const { spec, hasSpec } = useJsonRenderMessage(message.parts)
  const paths = live ? [] : homePathsIn(blocks.flatMap((block) => block.type === 'text' ? [block.text] : []).join('\n'))
  const found = useHomeFiles({ botId, threadId, paths })
  const bots = useBots().data ?? []
  const mentions = z.safeParse(Addressed, message.metadata).data?.mentions
  const born = useRef(coder && isSaved(message.id) ? sentAt(message.id) : Date.now())
  const wasLive = useRef(live)
  if (live && !wasLive.current && !coder) born.current = Date.now()
  wasLive.current = live
  const at = live && (!step || step === STARTING) ? writingAt(written.parts) : -1
  const writes = written.parts[at]
  const opened = useRef(all.at(-1)?.at ?? -1)
  const readFrom = useRef<number>(undefined)
  const paced = usePaced({ text: writes?.type === 'text' ? writes.text : '', id: at, live: writes?.type === 'text' && writes.state !== 'done' })
  const visible = closed(paced)
  const shows = at >= 0 && (writes?.type !== 'text' || !!visible.trim())
  // Claude Code and Codex send their words whole, so once they all show, it thinks.
  const writing = shows && !(coder && writes?.type === 'text' && paced === writes.text)
  const thinks = message.parts.at(-1)
  const starting = usePresence(live && !message.parts.length ? liveThread : undefined).agent
  const word = step ?? (thinks?.type === 'reasoning' && thinks.state !== 'done' && !thinks.text.trim() ? 'Thinking' : starting.step)
  const by = step ? use : starting.use
  const artifacts = [...new Map(message.parts.flatMap((part, index) => part.type === 'data-artifact' ? [[idOf(part.data) ?? index, part.data] as const] : [])).values()]
  const posted = message.parts.flatMap((part) => part.type === 'data-notified' ? part.data : [])
  const linked = live && !from ? [] : pageCards({ text: blocks.map((block) => block.type === 'text' && block.at !== at ? block.text : '').join('\n'), made: madeIn(message), before: pagesBefore.split(' ') }).map((id) => ({ id }))
  const words = new Map(all.map((block) => [block.at, block]))
  const flow = flowOf({ parts: written.parts, calls: steps?.calls ?? [] }).filter((item) => !('at' in item) || item.at !== at || shows)
  const reads = going && !working.length ? readingNow({ doing, flow, from: readFrom.current }) : undefined
  readFrom.current = reads && (readFrom.current ?? flow.length)
  const busy = live && !waits && !writing
  const now = busy ? { word, ...word && by && { use: usedBy(by) } } : reads
  const early = afterWords({ live: now, flow })
  const lasts = useLasting({ on: early, ms: AFTER_WORDS_MS })
  const list = replyList({ flow, runs, live: early && !lasts ? undefined : now })
  const mainReply = !!coder || (bot.id === botId && !named)
  const ownFace = mainReply ? <WorkingFace bot={bot} still={waits} /> : <Orb label={name} />
  const indicator = coder ? undefined : ownFace
  const stopButton = stop && <StopButton name={name} onStop={stop} />
  const stopRuns = () => {
    setStoppingRuns(true)
    void Promise.all(working.map((run) => stopThread({ botId: bot.id, threadId: run.id }))).catch(() => toast.error('Couldn’t confirm the stop. Try again.')).finally(() => setStoppingRuns(false))
  }
  // What it does about a result starts after a wait, which no clock counts.
  const again = going && !working.length ? Date.parse(startedAt ?? '') : NaN
  const took = workedOn([...turnsOf(message), ...runs.flatMap(({ stretches }) => stretches), ...again ? [{ startedAt: again, ms: Math.max(0, Date.now() - again) }] : []])
  // A reply an answer joined counts on from what it took before.
  const began = took.startedAt ?? beganAt(message)
  const turned = from ? began : Date.parse(startedAt ?? '') || born.current
  // Until the server says when it began, the clock stands at 0. One that starts from Send goes back when that time comes.
  const waited = live && !startedAt && !isSaved(message.id)
  if (waited) born.current = Date.now()
  const clock = live ? (waited ? Infinity : turned) : (going && began) || undefined
  const groups = list.filter(Array.isArray)
  // A new group can reuse the position of a Thinking row that disappeared after the first paragraph.
  const watching = useRef(false)
  useEffect(() => { watching.current = true }, [])
  const active = useContext(ActiveAgents)
  const link = agentLink(runs, open, last ? active : undefined)
  const waiting = going && last && working.length > 0 && (!open || !Array.isArray(list.at(-1)))
  const stays = staysVisible(runs)
  if (!live && error === 'Stopped.' && isEmpty(message)) return <StoppedLine main={mainReply} unread={unread} by={stoppedBy} onRetry={onRetry} />
  return <div data-reply={message.id} data-author={bot.id} data-going={live || going || undefined} className={cn('relative grid items-start', mainReply ? 'grid-cols-1' : 'grid-cols-[28px_minmax(0,1fr)] gap-2.5 @max-md:[&_.chat-table]:-ml-[38px]', continued && '-mt-3 phone:-mt-2')}>
    {mainReply ? !within && <span className="sr-only">{name}</span> : continued ? <span><span className="sr-only">{name}</span></span> : <Tooltip label={name} side="bottom"><span className={cn('-mt-1 grid size-7 shrink-0 place-items-center', live && !waits && !blocks.length && 'talking')}><Face bot={bot} size={28} state={live && !waits ? 'working' : 'idle'} /></span></Tooltip>}
    <CopyMenu text={textOf(message)} message={live ? undefined : message}><div className="flex min-w-0 flex-col gap-2 rounded-xl [&>.msg-t+.msg-t]:mt-2 [&>.msg-t+:not(.msg-t)]:mt-1 transition-[scale,box-shadow,background-color] pointer-coarse:select-none data-popup-open:-ml-2 data-popup-open:bg-card data-popup-open:pl-2 data-popup-open:pb-1.5 data-popup-open:shadow-menu">
      {named && !coder && !continued && <b className="-mb-1 text-caption leading-snug font-medium">{name}</b>}
      {(folds || going || (live && !waits && !within)) && <WorkHead from={clock} ms={took.ms} stopped={halted || !!stopped} agents={runs.length > 0} open={open} onOpen={setChosen}>
        {link && <Peek title="Agents" trigger={<Press aria-label={`Open agents, ${link.label}`} className={cn('flex max-w-[52%] items-center gap-1 pl-2 font-medium hover:text-ink phone:min-h-11', link.active && 'text-ink')}>
          {link.active && <span aria-hidden className="grid size-3.5 shrink-0 place-items-center rounded-full bg-sky-500/25 dark:bg-sky-400/25"><span className="size-1.5 rounded-full bg-sky-600 dark:bg-sky-400" /></span>}
          <span className="truncate">{link.label}</span><Chevron open={false} />
        </Press>}>{(close) => <AgentList botId={bot.id} runs={link.runs} spans={spans} close={close} />}</Peek>}
        {live && stopButton}{!live && !last && working.length > 0 && <StopButton name={[...new Set(working.map((run) => CODER_LOOK[run.coder].name))].join(' and ')} disabled={stoppingRuns} onStop={stopRuns} />}</WorkHead>}
      {folds && jobs.map((job) => <FoldPart key={job.id} open={open}><TaskSteps bot={bot} task={job} answer={message.parts} /></FoldPart>)}
      <PauseFollow value={onOpened}>{list.map((item) => {
        if (Array.isArray(item)) {
          const keep = item.filter(stays)
          return <FoldPart key={'lines-' + groups.indexOf(item)} open={open || !!keep.length}>
            <WorkList reply={whole} arriving={(live || going) && watching.current && chosen !== true} bot={bot} lines={!open && keep.length ? keep : item} runs={runs} face={indicator} folded={!open && !!keep.length} />
          </FoldPart>
        }
        const block = words.get(item.at)
        if (!block) return null
        if (block.type === 'card') return !inTask && hasSpec && <MessageCard key="card" spec={spec} loading={live} />
        const written = item.at === at
        const said = (live && !from) || item.at < begins ? block.text : withoutPageLines(block.text)
        const text = bullets(media(written ? visible : said))
        return text && <FoldPart key={'text-' + item.at} open={open || !asides.has(item.at)}>
          <ReplyText fresh={!asides.has(item.at) && item.at > opened.current} found={found} missing={missing} streaming={live} text={withMentions({ text, bots, mentions })} />
        </FoldPart>
      })}</PauseFollow>
      {waiting && <span role="status" className="flex min-h-7 items-center gap-2 text-sm text-mute">{indicator}<span className="shimmer">{waitingOnAgents(working.length)}</span></span>}
      {live && waits && <span role="status" className="flex min-h-7 min-w-0 items-center gap-2.5 text-sm text-ink">{mainReply && indicator}<span className="truncate">Waiting</span>{stopButton}</span>}
      {!inTask && <>
        {ids.length > 0 && <asks.Cards bot={bot} ids={ids} />}
        {message.parts.map((part, index) => part.type === 'data-webhook-setup' && <WebhookSetupCard key={index} botId={botId} card={part.data} done={done} />)}
        {[...artifacts, ...linked].map((data, index) => <NotAsked key={idOf(data) ?? index} botId={bot.id} ids={ids} artifact={idOf(data)}><parts.Artifact botId={botId} threadId={threadId} data={data} /></NotAsked>)}
        {message.parts.flatMap((part, index) => part.type === 'data-checks' ? part.data.filter((report) => report.runs.length).map((report, at) => <CheckCard key={`${index}-check-${at}`} report={report} />) : [])}
      </>}
      {posted.length > 0 && <NotifiedRow notified={posted} />}
      {!live && error === 'Stopped.' && <StoppedLine main by={stoppedBy} onRetry={onRetry} />}
      {!live && !!error && error !== 'Stopped.' && <ErrorLines botId={bot.id} error={inTask ? executionError(error) : error} onRetry={onRetry} />}
      {(!live || from) && z.safeParse(Notes, message.metadata).data?.notes.map((note) => <a key={note.path} href={note.path} className="flex items-center gap-1.5 text-caption text-mute no-underline hover:text-ink"><I icon={SparklesIcon} size={13} />{note.text}</a>)}
      {(!live || from) && <LearnedLines botId={bot.id} learned={z.safeParse(Learned, message.metadata).data?.learned} />}
    </div></CopyMenu>
  </div>
}

function AgentList({ botId, runs, spans, close }: { botId: string; runs: StartedRun[]; spans?: Record<string, RunSpan>; close: () => void }) {
  return useRuns({ botId, runs, spans }).map((run) => <RunOpens key={run.id} run={run} close={close} />)
}

const NONE: string[] = []

const metaOf = (message: BotMessage) => (message.metadata ?? {}) as { failed?: boolean; stopped?: boolean; stoppedBy?: unknown; carriesOn?: boolean; missing?: string[]; unfolded?: boolean; from?: string }

export const isEmpty = (message: BotMessage): boolean => message.parts.every((part) => part.type === 'step-start')

function endOf({ message, work }: { message: BotMessage; work?: Work }): string | undefined {
  const { failed, stopped } = metaOf(message)
  if (failed) return textOf(message) || CUT_OFF
  if (stopped) return 'Stopped.'
  if (work?.error) return work.error
  return isEmpty(message) && !isCut(message) ? 'Didn’t finish.' : undefined
}

const Notes = z.object({ notes: z.array(z.object({ text: z.string(), path: z.string().check(z.regex(/^\/(?:settings\/memory\?|bots\/\w+\/skills$)/)) })) })
const Learned = z.object({ learned: z.object({ skills: z.array(z.string()), remembered: z.array(z.string()) }) })
const skillName = (path: string) => skillTitle((path.split('/').at(-2) ?? path).replace(/\.md$/, ''))

function LearnedLines({ botId, learned }: { botId: string; learned?: z.infer<typeof Learned>['learned'] }) {
  if (!learned) return null
  return <div className="flex flex-col gap-1 text-caption text-mute">
    {learned.skills.map((path) => <a key={path} href={botPath({ botId, dialog: 'skills' })} className="flex min-w-0 items-center gap-1.5 text-mute no-underline hover:text-ink"><I icon={SparklesIcon} size={13} className="shrink-0" /><span className="truncate">Learned a skill: <span className="font-medium text-ink">{skillName(path)}</span></span></a>)}
    {learned.remembered.map((entry) => <a key={entry} href="/settings/memory" className="flex min-w-0 items-center gap-1.5 text-mute no-underline hover:text-ink"><I icon={SparklesIcon} size={13} className="shrink-0" /><span className="truncate">Remembered: {entry}</span></a>)}
  </div>
}

const Strong = ({ children }: { children?: ReactNode }) => <strong>{children}</strong>
export const REPLY_PARTS = { ...SIDES, a: ChatLink, code: FileCode, pre: Code, input: TaskBox, table: ChatTable, img: ChatImage, strong: Strong }
export const USER_PARTS = { a: ChatLink, code: FileCode, table: ChatTable }
export const USER_EXTENSIONS = [...EXTENSIONS, tree({ name: 'file-names', change: fileNames() })]

// The panel stays mounted through its closing transition. The final answer never changes parents.
function FoldPart({ open, children }: { open: boolean; children: ReactNode }) {
  return <Collapsible open={open} className="contents">
    <CollapsibleContent inert={!open} data-moves="" className="reply-fold min-w-0 data-starting-style:-mb-2 data-ending-style:-mb-2">{children}</CollapsibleContent>
  </Collapsible>
}

const ReplyText = memo(function ReplyText({ text: said, found, missing, streaming, fresh }: { fresh: boolean; text: string; found: Set<string> | undefined; missing?: string[]; streaming: boolean }) {
  const { agentId: botId, threadId } = useContext(ChatFiles)
  // Each new block fades in once. Words that were here when the chat opened don't.
  const [fades, setFades] = useState(fresh)
  useEffect(() => setFades(true), [])
  // The saved reply says which files the bot doesn't have. One that was watched live keeps what it looked up until then.
  const watched = useRef(false)
  watched.current ||= streaming
  const looksUp = watched.current && !missing
  const named = useHomeFiles({ botId, threadId, paths: looksUp ? filesNamedIn(said) : NONE })
  const shows = useMemo<Shows>(() => (path) => looksUp ? !!named?.has(path) : !missing?.includes(fileInHome(path) ?? ''), [looksUp, missing, named])
  const text = carriedOnce({ text: said, shows })
  const extensions = useMemo(() => [...EXTENSIONS, ...found?.size ? [tree({ name: 'home-files', change: linkHomeFiles(found)() })] : [], tree({ name: 'file-lines', change: fileLines(shows)() }), tree({ name: 'tagless', change: withoutTags })], [found, shows])
  return <ShownFiles value={shows}><div dir="auto" data-streaming={fades || undefined} className="msg-t lines text-sm"><div><Rendered text={text} extensions={extensions} components={REPLY_PARTS} /></div></div></ShownFiles>
})

export function CopyMenu({ text, message, children }: { text: string; message?: BotMessage; children: ReactElement }) {
  const touch = useMedia(TOUCH)
  const { copy, feedback } = useCopy()
  const phone = useMedia(PHONE)
  const put = message?.role === 'assistant' ? copyMarkdown : copyText
  const reply = useReply(message)
  if (!(touch || phone)) return children
  return <><LongPressMenu cancelOnDrag menu={(text || reply) && <>
    {reply && <DropdownMenuItem onClick={reply}><I icon={ArrowTurnBackwardIcon} size={16} />Reply</DropdownMenuItem>}
    {text && <DropdownMenuItem onClick={() => void copy(text, put)}><I icon={Copy01Icon} size={16} />Copy</DropdownMenuItem>}
  </>}>{children}</LongPressMenu>{feedback}</>
}

type Block = { type: 'text'; text: string; at: number } | { type: 'card'; at: number }

function stepAt(message: BotMessage): number {
  const at = message.parts.findIndex((part) => WORK.has(part.type))
  return at < 0 ? 0 : at
}

function blocksOf(message: BotMessage): Block[] {
  const card = message.parts.findIndex(({ type }) => type === 'data-spec')
  return message.parts.flatMap((part, at): Block[] => {
    if (at === card) return [{ type: 'card', at }]
    return part.type === 'text' && part.text.trim() ? [{ type: 'text', text: part.text, at }] : []
  })
}

export function workOf(message: BotMessage): Work | undefined {
  const work = message.parts.filter((part) => part.type === 'data-work').at(-1)
  if (work) return work.data
  return legacyWork({ events: message.parts.flatMap((part) => part.type === 'data-tool' ? [part.data] : []), calls: message.parts.flatMap((part) => part.type === 'data-calls' ? part.data : []) })
}

function ChatLink({ href, children }: { href?: string; children?: ReactNode }) {
  const shows = useContext(ShownFiles)
  if (href?.startsWith('#@')) return <MentionChip text={Children.toArray(children).join('')} botId={href.slice(2) || undefined} />
  const path = href === undefined ? undefined : linkedFile(href)
  if (path && !shows(path)) return children
  if (path) return <SentFile name={nameOf(path)} path={path} mediaType={mediaTypeOf(path)} />
  const outMedia = href?.startsWith('https://') ? mediaTypeOf(href) : ''
  if (href && playable(outMedia)) return <OutMedia href={href} mediaType={outMedia}>{children}</OutMedia>
  const artifact = href && wordsIn(children) === href && linkedPage(href)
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

export const cardPlaces = (said: BotMessage[]): Map<string, string> => new Map(said.flatMap((message) => changesOf(message).map((id) => [id, message.id] as const)))

const madeIn = (message: BotMessage): string[] => message.parts.flatMap((part) => part.type === 'data-artifact' ? idOf(part.data) ?? [] : [])

export function pagesBefore(said: BotMessage[]): Map<string, string> {
  const replies = said.filter(({ role }) => role === 'assistant')
  const pages = replies.map((message) => [...linkedPages(textOf(message)), ...madeIn(message)].join(' '))
  return new Map(replies.map(({ id }, at) => [id, pages[at - 1] ?? '']))
}

const uiMessages = new WeakMap<ChatMessage, BotMessage>()

export function uiMessageOf(message: ChatMessage): BotMessage {
  const known = uiMessages.get(message) ?? read(message)
  uiMessages.set(message, known)
  return known
}

// When it was written and after which step, from the server.
const notedIn = ({ providerMetadata }: Record<string, unknown>) => providerMetadata ? { providerMetadata: providerMetadata as { openhut: { at: number } } } : {}

export function read(message: ChatMessage): BotMessage {
  return { id: message.id, role: message.role, metadata: message.metadata, parts: message.parts.flatMap((part): BotPart[] => {
    const kind = part.type as PartKind
    switch (kind) {
      case 'text': return typeof part.text === 'string' ? [{ type: 'text', text: part.text, ...notedIn(part) }] : []
      case 'reasoning': return typeof part.text === 'string' ? [{ type: 'reasoning', text: part.text, state: part.state === 'streaming' ? 'streaming' : 'done', ...notedIn(part) }] : []
      case 'data-tool': return [{ type: 'data-tool', data: z.safeParse(ToolProgress, part.data).data ?? {} }]
      case 'data-work': return z.safeParse(Work, part.data).data ? [{ type: 'data-work', id: 'work', data: z.parse(Work, part.data) }] : []
      case 'data-calls': return [{ type: 'data-calls', data: z.safeParse(z.array(ChatCall), part.data).data ?? [] }]
      case 'data-asks': case 'data-changes': return [{ type: 'data-asks', data: z.safeParse(z.array(z.string()), part.data).data ?? [] }]
      case 'data-webhook-setup': return z.safeParse(WebhookSetup, part.data).data ? [{ type: 'data-webhook-setup', data: z.parse(WebhookSetup, part.data) }] : []
      case 'data-artifact': return [{ type: 'data-artifact', data: part.data }]
      case 'data-checks': return [{ type: 'data-checks', data: z.safeParse(z.array(CheckReport), part.data).data ?? [] }]
      case 'data-runs': return [{ type: 'data-runs', data: z.safeParse(z.array(StartedRun), part.data).data ?? [] }]
      case 'data-notified': return z.safeParse(Notified, part.data).data ? [{ type: 'data-notified', data: z.parse(Notified, part.data) }] : []
      case 'data-spec': return [{ type: 'data-spec', data: part.data as SpecDataPart }]
      case 'data-step': case 'data-read': return [{ type: kind, data: part.data ?? {} }]
      case 'data-again': return []
      case 'file': return typeof part.url === 'string' && typeof part.mediaType === 'string' ? [{ type: 'file', url: part.url, mediaType: part.mediaType, filename: typeof part.filename === 'string' ? part.filename : undefined }] : []
      default: kind satisfies never
    }
    return []
  }) }
}

export function textOf(message: BotMessage) {
  return replyText(message.parts)
}

