import { toast } from 'sonner'
import { cameFrom, navigate, useOpen } from '@/lib/router'
import { shownTitle } from '@/features/threads/thread-row'
import { botPath, threadRoute } from '@/config/paths'
import { heldLine, toldTasks } from '@openhut/common/threads/destination.ts'
import { activityRuns, askersOf, botActivity, lateTask, liveBelow, mainTask, runSpans } from '@openhut/common/threads/activity.ts'
import { dayStarts, sentAt } from '@openhut/common/threads/days.ts'
import { jobsOf, quoteOf, readsLater, STARTING, withoutCut } from '@openhut/common/threads/reply.ts'
import { helperIn } from '@openhut/common/threads/tag.ts'
import type { ReplyTo } from '@openhut/common/threads/thread.ts'
import { useBotsLive } from '@/db/presence'
import { CreditAlert } from '@/components/credit-alert'
import { PageHeader } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { createContext, Fragment, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useChat } from '@ai-sdk/react'
import { useVirtualizer, type VirtualItem } from '@tanstack/react-virtual'
import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query'
import { threadKey } from '@/lib/query-keys'
import { ArrowDown02Icon } from '@hugeicons/core-free-icons'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert'
import { Button, Press } from '@/components/ui/button'
import { LoadError } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import type { PaneProps } from '@/components/split-panel'
import { PaneHead } from '@/components/window'
import { useMe, usePersonName } from '@/db/people'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { instantMotion, useLast } from '@/lib/motion'
import { botState } from '@/components/status-badge'
import { RetryApply } from '@/components/bot-status'
import { useBots } from '@/db/bots'
import { Face } from '@/components/bot-face'
import { messageSource } from '@/features/threads/message-source'
import { SourceLine } from '@/features/threads/components/message-source'
import { TurnTransport } from '@/features/threads/api/turn-stream'
import { useArchiveChat, seeThread, useThread, touchThread, useChatTasks, useThreads, type ThreadWithMessages } from '@/db/threads'
import { stopThread, useRetryReply } from '@/features/threads/api/threads'
import { unsent, useUnsent } from '@/features/threads/api/unsent'
import { saidAfter } from '@/features/threads/said-after'
import { CardReply } from '@/features/threads/components/card'
import { Feedback } from '@/components/feedback'
import { plainError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { isLater, useAsks } from '@/db/asks'
import { mayAnswer } from '@/lib/asks'
import { ConfirmDialog } from '@/components/confirm-button'
import { editedDraft } from '@/components/ask-actions'
import { draftOf, keepDraft, keepPicked, pickedOf, startDraft, type Picked } from '@/lib/drafts'
import { outgoing, type From } from '@/features/threads/outgoing'
import { BotFavicon } from '@/features/threads/components/bot-favicon'
import { PauseFollow } from '@/features/threads/components/work'
import { useStickToBottom } from 'use-stick-to-bottom'
import { onceLoaded } from '@/lib/loaded'
import { useBotPose, useJoinThread, usePresence } from '@/db/presence'
import { doneText } from '@openhut/common/webhooks/setup.ts'
import { webhookOf } from '@/features/threads/components/webhook-message'
import { ChatRuns } from '@/features/threads/components/run-line'
import { MessageThread } from '@/features/threads/components/message-thread'
import { Replying } from '@/features/threads/components/reply'
import { TaskHistory } from './task-history'
import { StoppedLine, faceless, ChatAsks, ChatFiles, Day, Message, cardPlaces, changesOf, pagesBefore, isEmpty, textOf, workOf, uiMessageOf, type BotMessage, type AskSlots } from '@/features/threads/components/messages'
import { CommandLine, useHeld } from '@/features/threads/components/live'
import { Composer, ComposerSkeleton, ArchiveChat } from '@/features/threads/components/composer'
import { useAttachments, fileDrop, type Attachments } from '@/features/threads/components/file-drop'
import { retryableReply } from '@/features/threads/retry'
import { answeredLater, asCoder, authorOf, beganAt, coderOf, continuesReply, detailsBy, firstOf, isSaved, neverStarted, sameAsker, messageRef, senderOf, threadRows } from '@/features/threads/rows'
import { furthest, pendingStep, shouldResume, unsavedReply } from '@/features/threads/wake'
import { LinkLine, PlanCard } from '@/features/threads/components/progress-bar'
import { Skeleton } from '@/components/ui/skeleton'
import { ThreadHead, ContinueBar, PanelButton, WorkingOn } from '@/features/threads/components/thread-head'
import { ChatEmpty, Welcome, StartFailure } from '@/features/threads/components/chat-empty'

type Starters = (fill: (text: string) => void) => ReactNode
export type AboutApp = { id: string; title: string }

export function Chat({ covered = false, bot, threadId, about, asks, actions, float, tools: after, onTitle, starters }: { starters?: Starters; about?: AboutApp; covered?: boolean; bot: Bot; threadId: string; asks: AskSlots; actions?: ReactNode; float?: ReactNode; tools?: ReactNode; onTitle?: () => void }) {
  const tools = <>{actions}{after}</>
  const thread = useThread({ botId: bot.id, threadId })
  const shown = useLast(thread.data)
  const tasks = useChatTasks(threadId === bot.id, shown?.tasks)
  const asksIn = !useAsks(bot.id).isPending
  if (!shown || shown.id !== threadId || !asksIn || tasks.loading) return <ChatFrame covered={covered} bot={bot} tools={tools} onTitle={onTitle} composer={threadId === bot.id && <ComposerSkeleton />}>{thread.error ? <LoadError of={thread} className="m-auto" /> : <ThreadSkeleton />}</ChatFrame>
  return <ThreadView about={about} tasks={tasks.byRoot} covered={covered} key={shown.id} thread={shown} fetchedAt={thread.dataUpdatedAt} bot={bot} asks={asks} actions={actions} float={float} tools={after} onTitle={onTitle} starters={starters} />
}

function ThreadSkeleton() {
  return <div aria-hidden className="mx-auto mt-auto flex w-full max-w-[840px] flex-col gap-5 pb-2 phone:gap-4">
    <Skeleton className="ml-auto h-10 w-[42%] rounded-xl" />
    <div className="flex flex-col gap-2.5"><Skeleton className="h-3.5 w-[78%]" /><Skeleton className="h-3.5 w-[92%]" /><Skeleton className="h-3.5 w-[56%]" /></div>
    <Skeleton className="ml-auto h-10 w-[28%] rounded-xl" />
    <div className="flex flex-col gap-2.5"><Skeleton className="h-3.5 w-[86%]" /><Skeleton className="h-3.5 w-[64%]" /></div>
  </div>
}

function ThreadView({ about, tasks, covered, thread, fetchedAt, bot, asks, actions, float, tools, onTitle, starters }: { starters?: Starters; about?: AboutApp; tasks: ReturnType<typeof useChatTasks>['byRoot']; covered: boolean; thread: ThreadWithMessages; fetchedAt: number; bot: Bot; asks: AskSlots; actions: ReactNode; float: ReactNode; tools: ReactNode; onTitle?: () => void }) {
  const coder = coderOf(thread.messages)
  const foreground = useRef(!covered)
  useLayoutEffect(() => {
    foreground.current = !covered
    return () => { foreground.current = false }
  }, [covered])
  const activeTurn = useRef(thread.activeTurn)
  activeTurn.current = thread.activeTurn
  const transport = useMemo(() => new TurnTransport<BotMessage>({
    threadId: thread.id,
    activeTurn: () => activeTurn.current,
  }), [thread.id, bot.id])
  const [status, setStatus] = useState('')
  const stored = useMemo(() => thread.messages.map(uiMessageOf), [thread.messages])
  const storedIds = useMemo(() => new Set(stored.map((message) => message.id)), [stored])
  const lastReply = [...stored].reverse().find((message) => message.role === 'assistant')
  const stopped = stored.at(-1)?.role === 'user' && (lastReply?.metadata as { stopped?: unknown } | undefined)?.stopped === true ? lastReply : undefined
  const completed = useRef<string | null>(null)
  const resuming = useRef<string | null>(null)
  const chat = useChat<BotMessage>({
    id: thread.id, messages: stored, transport, throttle: STREAM_THROTTLE_MS,
    onData: (part) => { if (part.type === 'data-status') setStatus(part.data.text) },
    onFinish: ({ message, isAbort, isError, isDisconnect }) => {
      if (!isAbort && !isError && !isDisconnect) completed.current = message.id
      setStatus('')
      // A committed send can finish in the background. Refresh its own
      // data without promoting a stale snapshot into the foreground list.
      if (foreground.current && !coder) touchThread(thread)
      else void refresh()
    },
  })
  const attachments = useAttachments({ botId: bot.id, threadId: thread.id })
  const files = useMemo(() => ({ agentId: bot.id, threadId: thread.id }), [bot.id, thread.id])
  const streaming = chat.status === 'submitted' || chat.status === 'streaming'
  const ready = !streaming
  const retryReply = useRetryReply({ botId: bot.id, threadId: thread.id })
  const [retrying, setRetrying] = useState(0)
  const retries = useRef(new Map<string, { agentId: string; sent: Promise<unknown> }>())
  const client = useQueryClient()
  const [stopping, setStopping] = useState<{ partial?: BotMessage; sentSince?: boolean }>()
  const idle = !thread.activeTurn && thread.turns.length === 0
  const coderReply = coder && thread.activeWork && !thread.activeTurn && !thread.archived
    ? [...stored].reverse().find(message => message.role === 'assistant' && !(message.metadata as { notice?: boolean } | undefined)?.notice) : undefined
  const running = (coderReply?.metadata as { working?: boolean } | undefined)?.working === true
  const kept = useUnsent().filter((each) => each.thread === thread.id)
  const sending = kept.filter((each) => each.state === 'sending' && !each.later)
  const [starting, setStarting] = useState('')
  useEffect(() => {
    if (!idle) return setStarting('')
    const timer = setTimeout(() => setStarting(''), START_MS)
    return () => clearTimeout(timer)
  }, [idle, starting])
  const unanswered = thread.messages.at(-1)
  const busy = !stopping && (streaming || !idle || running || retrying > 0 || retryReply.isPending || sending.length > 0 || (!!unanswered && messageRef(unanswered) === starting))
  const refresh = () => client.invalidateQueries({ queryKey: threadKey(thread.id) })
  const user = useMe().data?.user
  const me = user?.email ?? ''
  const stop = useMutation({
    mutationKey: STOP,
    mutationFn: ({ only, task = thread.id }: { only?: string; task?: string }) => stopThread({ botId: bot.id, threadId: task, only }),
    onError: () => setStopping(undefined),
    onSettled: refresh,
  })
  const stopCommands = useMutation({ mutationKey: STOP, mutationFn: () => stopThread({ botId: bot.id, threadId: thread.id, commands: true }), onSettled: refresh })
  useEffect(() => { if ((idle || stopping?.sentSince) && !stop.isPending) setStopping(undefined) }, [idle, fetchedAt, stop.isPending, stopping])
  const stoppedAt = Math.max(0, ...useMutationState({ filters: { mutationKey: STOP }, select: ({ state }) => state.submittedAt }))
  const threads = useThreads()
  const helped = thread.id === bot.id && !busy ? threads.data?.filter((each) => each.agentId === bot.id && each.root && each.startedBy === me && each.turns.some((turn) => turn.agentId !== bot.id)) ?? [] : []
  const commanded = !busy && !!thread.commands?.length
  const behind = helped.length > 0 || commanded
  const stopAll = () => {
    if (commanded) stopCommands.mutate()
    if (behind) return helped.forEach((each) => stop.mutate({ task: each.id }))
    // The SDK can clear its tail before the stopped reply reaches the cache.
    setStopping({ partial: tailLive && !isEmpty(tailLive) ? { ...tailLive, metadata: { ...tailLive.metadata as object, stopped: true, stoppedBy: me } } : undefined })
    void chat.stop()
    stop.mutate({})
  }
  const [retryErrors, setRetryErrors] = useState<string[]>([])
  const retryMessage = (id: string) => {
    setRetryErrors((all) => all.filter((each) => each !== id))
    return retryReply.mutateAsync(id).catch(() => setRetryErrors((all) => [...all, id]))
  }
  // Retry is only available for the replies after the last prompt. Index that tail once.
  const latestReplies = useMemo(() => {
    const start = thread.messages.map((message) => message.role).lastIndexOf('user') + 1
    return new Set(thread.messages.slice(start).map((message) => message.id))
  }, [thread.messages])
  const retryFor = (message: BotMessage) => {
    if (thread.readOnly || message.role !== 'assistant' || !latestReplies.has(message.id)) return undefined
    if (!(retryableReply(message) || isEmpty(message) || message.id === thread.messages.at(-1)?.id)) return undefined
    return () => {
      const botId = typeof (message.metadata as { agentId?: unknown } | undefined)?.agentId === 'string' ? String((message.metadata as { agentId: string }).agentId) : thread.lead
      flushSync(() => setRetrying((count) => count + 1))
      const sent = retryMessage(message.id).finally(() => { retries.current.delete(message.id); setRetrying((count) => count - 1) })
      retries.current.set(message.id, { agentId: botId, sent })
      return sent
    }
  }
  useJoinThread(covered ? undefined : thread.id)
  useEffect(() => {
    if (ready && chat.messages !== stored && (!thread.activeTurn || completed.current !== thread.activeTurn)) chat.setMessages(stored)
  }, [stored, thread.activeTurn, chat.status === 'ready'])
  useEffect(() => {
    const id = thread.activeTurn
    if (!ready || !id || stopping || !shouldResume({ turn: id, completed: completed.current, resuming: resuming.current, stored: storedIds })) return
    resuming.current = id
    void chat.resumeStream().finally(() => { if (resuming.current === id) resuming.current = null })
  }, [thread.activeTurn, fetchedAt, ready, stopping])
  useSeen({ covered, botId: bot.id, threadId: thread.id, count: thread.messages.length })
  useEffect(() => unsent.forget(thread.messages.map(messageRef)), [thread.messages])
  const [sent, setSent] = useState(0)
  const [filled, setFilled] = useState(0)
  const fill = (text: string) => startDraft({ threadId: thread.id, text })
  const edit = (message: BotMessage) => {
    unsent.forget([message.id])
    keepDraft({ threadId: thread.id, text: [textOf(message), draftOf(thread.id)].filter(Boolean).join('\n') })
    attachments.restore(message.parts.flatMap((part) => part.type === 'file' ? [{ object: 'file' as const, name: part.filename ?? 'File', path: part.url, size: 0, mediaType: part.mediaType }] : []))
    setFilled((count) => count + 1)
  }
  const asksHere = useAsks(bot.id).data ?? []
  const [openedAt] = useState(() => Math.max(Date.now(), ...stored.slice(-1).map((message) => sentAt(message.id)).filter(Number.isFinite)))
  const [chosen, setPicked] = useState(() => pickedOf(thread.id))
  const picked = thread.messages.some((message) => message.id === chosen?.id) ? chosen : undefined
  const choose = (next?: Picked) => {
    setPicked(next)
    keepPicked({ threadId: thread.id, picked: next })
  }
  const [dropped, setDropped] = useState(false)
  useEffect(() => setDropped(false), [about?.id])
  const app: ReplyTo | undefined = about && !dropped ? { kind: 'app', id: about.id, name: about.title } : undefined
  const send = ({ text, people = [], from }: { text: string; people?: string[]; from: From }) => {
    if (!foreground.current) return
    const way = outgoing({ text, from, busy, helped: behind, files: attachments.items.length > 0, picked, app, last: stored.at(-1)?.id })
    if (from !== 'card') choose(undefined)
    if (way === 'stop') return stopAll()
    const { replyTo, typedAfter } = way
    if (stop.isError) stop.reset()
    if (stopCommands.isError) stopCommands.reset()
    setStopping((now) => now && { ...now, sentSince: true })
    setRetryErrors([])
    // A coder detail is openable, but must never enter the ordinary thread list.
    if (coder) void refresh()
    else touchThread(thread)
    setSent((count) => count + 1)
    const files = from === 'card' ? [] : attachments.items.flatMap(({ file }) => file ? [{ type: 'file' as const, mediaType: file.mediaType, filename: file.name, url: file.path }] : [])
    if (from !== 'card') attachments.clear()
    const id = `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
    if (!busy) setStarting(id)
    unsent.send({
      thread: thread.id, later: busy, typedAfter, edited: from === 'card' ? undefined : editedDraft(asksHere),
      people: people.length ? people : undefined,
      replyTo: replyTo && { kind: replyTo.kind, id: replyTo.id },
      message: { id, role: 'user', parts: [{ type: 'text', text }, ...files], metadata: replyTo && { replyTo } },
    })
  }
  const retry = () => {
    chat.clearError()
    void refresh()
  }
  const tail = chat.messages.at(-1)
  const answered = stored.at(-1)?.role === 'assistant'
  useEffect(() => { if (streaming && idle && tail?.role === 'assistant' && storedIds.has(tail.id)) void chat.stop() }, [fetchedAt, idle])
  const read = (streaming || !answered || tail?.id === thread.activeTurn || tail?.id === completed.current) && tail?.role === 'assistant' ? unsavedReply(tail, storedIds) : undefined
  const tailLive = furthest({ live: read, left: unsavedReply(leftOff.get(thread.id), storedIds), turn: thread.activeTurn })
  const newest = useRef(tailLive)
  useEffect(() => {
    newest.current = tailLive
    if (tailLive !== leftOff.get(thread.id)) leftOff.delete(thread.id)
  })
  useEffect(() => () => { if (newest.current) leftOff.set(thread.id, newest.current) }, [thread.id])
  const partial = stopping ? unsavedReply(stopping.partial, storedIds) : tailLive
  const live = useMemo(() => partial && { ...partial, parts: withoutCut(partial.parts) }, [partial])
  const optimistic = sending.map((each) => each.message)
  const bots = useBots().data
  const rows = threadRows({ stored: retries.current.size ? stored.map((message) => retries.current.has(message.id) ? { ...message, parts: [] } : message) : stored, live, runId: running ? coderReply?.id : undefined, optimistic, queued: kept.filter((each) => !sending.includes(each)).map((each) => each.message), lead: thread.lead, turns: stopping ? [] : thread.turns, busy })
  const held = new Map(kept.filter((each) => each.state === 'waiting').map((each) => [each.message.id, each]))
  const shown = rows.flatMap((row) => row.kind === 'message' && !row.queued ? [row.message] : [])
  const positions = new Map(shown.map((message, index) => [message, index]))
  const last = shown.at(-1)
  const streamFailure = chat.error && !busy && last?.role === 'assistant' ? plainError(chat.error.message) : undefined
  const mine = [...shown].reverse().find((message) => message.role === 'user' && !webhookOf(message.metadata) && (senderOf({ message, people: user ? [user] : [] }) ?? me) === me)
  const said = saidAfter(shown)
  const setupsDone = ({ message, index }: { message: BotMessage; index: number }) => message.parts.some((part) => part.type === 'data-webhook-setup' && said(index, doneText(part.data)))
  const livePresence = usePresence(thread.id).agent
  const board = useBotsLive().get(bot.id)
  const work = botActivity(bot.id, board, threads.data ?? [])
  const cards = cardPlaces(shown)
  const pages = pagesBefore(shown)
  const carded = new Set(cards.keys())
  const wanted = cards.get(useOpen()?.split(':')[1] ?? '')
  const openAsks = asksHere.filter((ask) => ask.status === 'open' && !isLater(ask) && (ask.threadId ?? bot.id) === bot.id && mayAnswer({ bot, ask }))
  const listed = work.items.flatMap((item) => openAsks.length && item.waiting && item.id === bot.id ? openAsks.map((ask) => ({ ...item, title: ask.title.replaceAll('**', ''), ask: ask.id })) : [item])
  const nameOf = (id: string) => bots?.find((each) => each.id === id)?.name
  const personOf = usePersonName()
  const emailOf = (message: BotMessage) => senderOf({ message, people: user ? [user] : [] })
  const lead = nameOf(thread.lead)
  const phone = useMedia(PHONE)
  const many = thread.members.length > 1 && lead ? (phone ? `Message ${lead}` : `Message ${lead}, or tag a bot with @`) : undefined
  const stopOne = thread.members.length > 1 ? (only: string) => {
    const pending = [...retries.current.values()].filter((each) => each.agentId === only).map((each) => each.sent)
    return Promise.all(pending).then(() => stop.mutate({ only }))
  } : undefined
  const pick = (message: BotMessage) => {
    const author = authorOf({ message, lead: thread.lead })
    const other = author !== bot.id && !!nameOf(author)
    const name = message.role === 'user' ? personOf(emailOf(message) ?? me) : nameOf(author) ?? bot.name
    choose({ kind: 'message', id: message.id, name, text: quoteOf(message.parts), ...message.role === 'assistant' && other && { agentId: author } })
  }
  const acts = useRef({ retryFor, stopOne, send, pick })
  acts.current = { retryFor, stopOne, send, pick }
  const onRetryRow = useCallback((message: BotMessage) => acts.current.retryFor(message)?.(), [])
  const onStopRow = useCallback((only: string) => acts.current.stopOne?.(only), [])
  const onCardReply = useCallback((text: string) => { acts.current.send({ text, from: 'card' }); return true }, [])
  const coded = useRef(new WeakMap<BotMessage, BotMessage>())
  const asShown = (message: BotMessage) => {
    if (!coder) return message
    const known = coded.current.get(message) ?? asCoder(message, coder)
    coded.current.set(message, known)
    return known
  }
  const stopOf = ({ message, going }: { message: BotMessage; going: boolean }) => {
    if ((message.metadata as { working?: unknown } | undefined)?.working === true) return undefined
    return going && busy && stopOne ? onStopRow : undefined
  }
  const progress = threads.data?.find((each) => each.id === thread.id)?.progress ?? thread.progress
  const inline = thread.root ? undefined : progress
  const pane = useContext(InPane)
  const onTask = mainTask(board)
  const answering = retrying > 0 || (!stopping && rows.some((row) => row.kind === 'pending' || row.live))
  const told = useMemo(() => toldTasks(stored), [stored])
  const asking = openAsks.length > 0
  const spans = useMemo(() => runSpans(shown), [stored, live])
  const places = useMemo(() => detailsBy({ said: stored, tasks: tasks.values(), current: answering ? onTask : undefined, open: (task) => !!heldLine({ task, told, carded: asking }) }), [stored, tasks, told, asking, answering, onTask])
  const doing = onTask === thread.id ? work.items.find(item => item.id === thread.id)?.detail : undefined
  const placeOf = (iso?: string) => {
    const time = Date.parse(iso ?? '') || Infinity
    for (let at = rows.length - 1; at >= 0; at--) {
      const row = rows[at]
      if (row.kind !== 'pending' && !row.queued && beganAt(row.message) <= time) return at
    }
    return -1
  }
  const plan = inline?.steps.length ? placeOf(inline.at) : -1
  // A request that was open when you came in stays below what was said by then. Later messages go under it.
  const askedAt = ({ status, createdAt, answeredAt }: Ask) => {
    if (thread.root || thread.parentId) return -1
    const settled = status !== 'open' && answeredAt && Date.parse(answeredAt) < openedAt
    return placeOf(settled ? createdAt : new Date(Math.max(Date.parse(createdAt), openedAt)).toISOString())
  }
  const links = inline?.links.map((link) => ({ link, at: placeOf(link.at) })) ?? []
  const archiveChat = useArchiveChat(bot.id)
  const lastId = thread.messages.at(-1)?.id
  const [archiving, setArchiving] = useState(false)
  const archive = thread.id === bot.id && bot.canEdit && lastId && <><ArchiveChat
    disabled={busy || !!stopping || !!kept.length || !!thread.activeWork || !!thread.commands || attachments.uploading || archiveChat.isPending}
    onArchive={() => setArchiving(true)} />
    <ConfirmDialog safe open={archiving} onOpenChange={setArchiving} question="Archive this chat?" detail="A fresh chat starts here for everyone. This one is saved, and the new chat links to it until someone writes there." action="Archive" onConfirm={async () => {
      const saved = await archiveChat.mutateAsync(lastId).catch((error: Error) => { throw new Error(plainError(error.message)) })
      chat.clearError()
      choose(undefined)
      toast('Chat archived', { action: { label: 'View chat', onClick: () => navigate(threadRoute({ botId: bot.id, threadId: saved.id })) } })
    }} /></>
  const main = thread.id === bot.id || !!thread.savedChat
  const stopsHere = !!pane && !phone && !pane.sheet && !pane.enlarged && onTask === thread.id && !board?.threads.some((each) => each.id !== bot.id && (each.taskId ?? each.id) === thread.id && each.agent.state !== 'idle')
  const closed = !!thread.root || !!thread.parentId || thread.archived
  const canReply = !closed && !thread.readOnly
  const jump = useRef<Jump>(() => false)
  const days = dayStarts({ ids: rows.map((row) => row.kind === 'message' ? row.message.id : ''), now: Date.now() })
  const replying = useMemo(() => ({
    reply: canReply ? (message: BotMessage) => acts.current.pick(message) : undefined,
    show: (id?: string) => jump.current(id),
  }), [canReply])
  const codingTask = thread.root && thread.source === 'app' && activityRuns(thread.messages).length > 0
  const feedback = <div className="mx-auto w-full max-w-[904px] px-8 group-data-pane/drop:px-4 @max-md:px-4 phone:px-3">
    <Feedback error={stop.error} message={`Couldn’t confirm the stop${stop.variables?.only ? ` for ${nameOf(stop.variables.only) ?? 'this bot'}` : ''}. Check the latest reply and try again.`} />
    <Feedback error={stopCommands.error} message="Couldn’t stop the command. Try again." />
    <Feedback error={retryErrors.length} message="Couldn’t retry the reply. Check the latest message and try again." />
  </div>
  const asked = rows.filter((row) => row.kind === 'message' && row.message.role === 'user' && !row.queued).at(-1)
  const flush = faceless({ thread, bot })
  const end = rows.at(-1)
  const waitingLast = end?.kind === 'message' && end.queued
  const above = rows.slice(0, -1).some((row) => row.kind === 'message' && row.live)
  const waits = main && asked?.kind === 'message' && rows.some((row) => row.kind === 'pending' && row.agentId === bot.id) && !thread.turns.some((turn) => turn.agentId === bot.id)
  const helper = waits ? helperIn({ text: textOf(asked.message), bots: bots ?? [], lead: bot.id }) : undefined
  const working = (answering && !helper) || thread.id !== bot.id ? undefined : liveBelow({ commands: thread.commands, jobs: work.items, checking: work.checking, bot: bot.id, said: shown })
  const begun = asked?.kind === 'message' && work.items.some((job) => job.root === asked.message.id)
  const doingNow = helper && !begun ? { title: 'Thinking', teammate: helper.id } : working
  const below = useHeld({ line: doingNow, off: answering || !!stopping || Date.now() - stoppedAt < STOPPED_MS })
  // The bot reads what its own job did and answers in the reply that started it.
  const carriesOn = below?.job && end?.kind === 'message' && !end.live && end.message.role === 'assistant' && jobsOf(end.message).includes(below.job) ? shownTitle(below.title) : undefined
  const belowLine = below && !carriesOn && <CommandLine bot={bots?.find((each) => each.id === below.teammate) ?? bot} command={{ ...below, title: stopCommands.isPending ? 'Stopping…' : shownTitle(below.title) }} />
  const conversation = <>
    {codingTask ? null : rows.length ? <>
      {thread.id === bot.id && <Welcome bot={bot} />}
      <Rows id={thread.id} jump={jump} wanted={wanted} entries={rows.flatMap((row, at) => {
        if (row.kind === 'message' && row.message.role === 'user' && (thread.parentId || (thread.root && thread.source === 'app' && at === 0))) return []
        if (row.kind === 'pending' && helper) return []
        if (row.kind === 'pending' && row.agentId !== bot.id && !bots?.some((each) => each.id === row.agentId)) return []
        const key = row.kind === 'message' && row.message.role === 'user' ? `user-${messageRef(row.message)}` : `row-${at}`
        return [{ at, key, size: sizeOf(row), id: row.kind === 'message' ? row.message.id : undefined, from: row.kind === 'message' ? firstOf(row.message) : undefined, apart: at > 0 && isQuestion(row) && !isQuestion(rows[at - 1]!) }]
      })}>{(at) => {
        const row = rows[at]!
        const message = row.kind === 'pending' ? asCoder<BotMessage>({ id: `pending-${row.agentId}`, role: 'assistant', parts: [], metadata: { agentId: row.agentId } }, coder) : row.message
        const queued = row.kind === 'message' && !!row.queued
        const waiting = queued && held.get(messageRef(message))
        if (waiting) return <div className="flex flex-col gap-1">
          <Message bot={bot} thread={thread} message={message} seen={false} entering={false} live={false} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Feedback error={waiting.problem} message={`Not sent. ${waiting.problem}`} />
            {!waiting.problem && <Feedback message="Sends when you’re back online" />}
            <span className="flex gap-2">
              {waiting.problem && <Button size="sm" variant="secondary" onClick={() => unsent.again(message.id)}>Try again</Button>}
              <Button size="sm" variant="ghost" onClick={() => edit(message)}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => unsent.forget([message.id])}>Delete</Button>
            </span>
          </div>
        </div>
        const index = positions.get(message) ?? -1
        if (row.kind === 'message' && !queued && index < 0) return null
        const live = row.kind === 'pending' || row.live
        const retried = retries.current.has(message.id)
        const nested = !!thread.root || !!thread.parentId
        const before = rows[at - 1]
        const author = message.role === 'assistant' ? authorOf({ message, lead: thread.lead }) : undefined
        const other = !!author && author !== bot.id && !!nameOf(author)
        const turned = author === bot.id && before?.kind === 'message' && before.message.role === 'assistant' && authorOf({ message: before.message, lead: thread.lead }) !== bot.id
        const task = tasks.get(message.id)
        const lines = links.filter((each) => each.at === at)
        const day = main && days.get(at)
        const step = () => {
          const now = thread.computerStarting && !other ? STARTING : status
          if (row.kind !== 'pending') return (live && now) || (retried ? 'Thinking' : undefined)
          return pendingStep({ queued: row.state === 'queued', watched: livePresence.agentId === row.agentId && livePresence.state !== 'idle', status: now })
        }
        const shownMessage = <Message bot={bot} thread={thread} doing={at === rows.length - 1 ? carriesOn : undefined} jobs={live || message.role === 'user' ? undefined : places.get(message.id)} elsewhere={changesOf(message).filter((id) => cards.get(id) !== message.id).join(' ')} pagesBefore={pages.get(message.id)} unread={isEmpty(message) && neverStarted({ message, said: shown })} message={live ? asShown(message) : message} continued={nested && continuesReply(before, message, thread.lead)}
          done={index >= 0 && setupsDone({ message, index })} seen={message === mine} later={queued && (answeredLater(message) || !isSaved(message.id)) ? readsLater({ bot: bot.name, same: sameAsker({ rows, at, senderOf: (each) => emailOf(each) ?? me }) }) : undefined} entering={queued || optimistic.includes(message)}
          last={message === last} live={(live && !stopping) || retried} step={step()} failure={message === last && streamFailure ? streamFailure : undefined}
          onRetry={!closed && !live && !queued && !retried && retryFor(message) ? onRetryRow : undefined} onStop={stopOf({ message, going: live || retried })} />
        return <Fragment>
          {day && <Day label={day} />}
          {nested ? <div className="group/said min-w-0">{shownMessage}</div> : <MessageThread bot={bot} message={message} live={live} other={other} linked={lines.length > 0} turned={turned}
            late={index < 0 ? undefined : lateTask({ said: shown, at: index, tasks: thread.tasks })} askers={askersOf({ message, said: shown, senderOf: emailOf })}
            work={task && places.get(message.id)?.includes(task) && heldLine({ task, told, carded: asking }) ? task : undefined}
            details={message.role === 'user' ? places.get(message.id) ?? [] : []}>{shownMessage}</MessageThread>}
          {lines.map(({ link }) => <LinkLine main={flush} key={link.url} link={link} />)}
          {at === plan && inline && <PlanCard main={flush} thread={{ ...thread, progress }} />}
          <asks.Pending bot={bot} threadId={thread.id} shown={carded} here={(ask, linked) => !linked && askedAt(ask) === at} />
        </Fragment>
      }}</Rows>
    </> : thread.id === bot.id && <ChatEmpty bot={bot}>{!thread.readOnly && starters?.(fill)}</ChatEmpty>}
    {(last?.role === 'user' && (stopping || (!busy && stopped))) && <StoppedLine main={flush} by={me} unread={!stopping} onRetry={closed || thread.readOnly || !stopped || stopping ? undefined : () => retryMessage(stopped.id)} />}
  </>
  return <Replying value={replying}><ChatRuns value={spans}><ChatAsks value={asks}><ChatFiles value={files}><CardReply value={thread.readOnly || thread.archived ? undefined : onCardReply}><ChatFrame covered={covered} still={!!waitingLast || above} bot={bot} thread={thread} working={thread.id === bot.id && <WorkingOn bot={bot} work={{ ...work, items: listed }} />} sent={sent} float={float} tools={<>{actions}{tools}</>} onTitle={onTitle} onFiles={attachments.add} composer={<>{feedback}{closed ? (busy || thread.activeWork) && !stopsHere && <div className="flex border-t border-hair px-4 py-3">
      <Button variant="action" className="ml-auto" disabled={stop.isPending} onClick={stopAll}>{stop.isPending ? 'Stopping…' : 'Stop'}</Button>
    </div> : thread.readOnly ? <ContinueBar thread={thread} /> : <Composer key={filled} covered={covered} bot={bot} threadId={thread.id} busy={busy || behind} quiet={!rows.length} attachments={attachments} archive={archive} placeholder={picked?.agentId ? `Message ${picked.name}` : many} members={thread.members} replyTo={picked ?? app} onDropReply={() => picked ? choose(undefined) : setDropped(true)} onSend={send} onStop={stopAll} />}</>}>
    {thread.root ? <TaskHistory bot={bot} thread={{ ...thread, progress }} doing={doing}>{conversation}</TaskHistory> : conversation}
    <asks.Pending bot={bot} threadId={thread.id} shown={carded} here={(ask, linked) => linked || askedAt(ask) < 0} />
    <div data-line className={cn(waitingLast ? 'mt-6' : 'mt-1.5', 'min-h-9.5 pb-4')}>{belowLine}</div>
    {chat.error && !busy && !streamFailure && !(last && workOf(last)?.error) && <Alert variant="destructive" className={cn('mb-4 w-auto', !flush && 'ml-10')}><AlertDescription className="pr-24">{plainError(chat.error.message)}</AlertDescription><AlertAction><Button variant="secondary" size="sm" onClick={retry}>Try again</Button></AlertAction></Alert>}
  </ChatFrame></CardReply></ChatFiles></ChatAsks></ChatRuns></Replying>
}

const leftOff = new Map<string, BotMessage>()
const STREAM_THROTTLE_MS = 50
const START_MS = 10_000
const STOPPED_MS = 5000
const STOP = ['stop-chat']

const READING_LINE_PX = 48
const SETTLE_MS = 120
const HOLD_MS = 500
const AT_END_PX = 70
const FOLLOW = { damping: 0.7, stiffness: 0.1, mass: 1.25 }
const SEND = { damping: 0.5, stiffness: 0.2, mass: 1.25 }

function ChatFrame({ covered = false, still = false, bot, thread, working, composer, float, tools, onTitle, onFiles, sent, children }: { covered?: boolean; still?: boolean; bot: Bot; thread?: ThreadWithMessages; working?: ReactNode; composer?: ReactNode; float?: ReactNode; tools?: ReactNode; onTitle?: () => void; onFiles?: Attachments['add']; sent?: number; children: ReactNode }) {
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const pose = useBotPose(bot)
  const [place] = useState(() => thread && seenAt(thread.id)?.place)
  const [loaded, setLoaded] = useState(!thread)
  const glides = loaded && !phone && !instantMotion()
  const { scrollRef, contentRef, isAtBottom, scrollToBottom, stopScroll, state } = useStickToBottom({ ...FOLLOW, initial: place === undefined && 'instant', resize: glides && !still ? 'smooth' : 'instant' })
  const pause = useCallback((open: boolean) => { if (open) stopScroll() }, [stopScroll])
  const pinned = useRef(place === undefined)
  const was = useRef({ top: 0, height: 0, view: 0 })
  const stay = useCallback(() => void scrollToBottom({ animation: 'instant', ignoreEscapes: !phone, duration: HOLD_MS }), [phone, scrollToBottom])
  // The stick-to-bottom hook observes messages, but the keyboard can resize the viewport.
  const followLatest = useCallback(() => {
    if (phone ? !pinned.current : !state.isAtBottom) return
    // Something closing under the chat moves its scroll up. The hook must not take that for a person scrolling away.
    state.resizeDifference = 1
    requestAnimationFrame(() => setTimeout(() => { state.resizeDifference = 0 }, 1))
    if (!phone && typeof state.animation?.behavior === 'object') return
    state.scrollTop = state.targetScrollTop
    if (phone || !state.animation?.ignoreEscapes) stay()
  }, [phone, state, stay])
  useLayoutEffect(() => {
    if (!scrollRef.current) return
    const resize = new ResizeObserver(followLatest)
    resize.observe(scrollRef.current)
    return () => resize.disconnect()
  }, [scrollRef, followLatest])
  // The hook follows a new line one frame late, which makes the messages waiting under it jump.
  useLayoutEffect(() => {
    if (!still || !contentRef.current) return
    const resize = new ResizeObserver(() => { if (state.isAtBottom) state.scrollTop = state.targetScrollTop })
    resize.observe(contentRef.current)
    return () => resize.disconnect()
  }, [still, contentRef, state])
  // Keep readers on the same line while the split changes the wrapping width.
  // Rows are measured again a frame later, so the line is held until they settle.
  // A pinned chat remains owned by useStickToBottom.
  useLayoutEffect(() => {
    const log = scrollRef.current
    const content = contentRef.current
    if (phone || !log || !content) return
    let width = log.clientWidth
    let height = content.offsetHeight
    let anchors: { node: Element; top: number }[] = []
    let reading = false
    let expanded: Element | null = null
    let frame = 0
    let until = 0
    const atEnd = () => log.scrollHeight - log.clientHeight - log.scrollTop <= 2
    const offset = (node: Element) => node.getBoundingClientRect().top - log.getBoundingClientRect().top
    const remember = () => {
      if (frame || log.clientWidth !== width || !log.checkVisibility({ visibilityProperty: true })) return
      const box = log.getBoundingClientRect()
      const table = expanded?.getBoundingClientRect()
      if (!table || table.bottom <= box.top || table.top >= box.bottom) expanded = null
      // What was clicked last takes priority while visible. The texts below count in a gap, and when the line itself folds away.
      const line = box.top + READING_LINE_PX
      const hit = document.elementsFromPoint(box.left + box.width / 2, line).find((each) => content.contains(each) && each.closest('[data-index]') && !each.querySelector('.msg-t'))
      const below = ['.msg-t', '[data-index]'].flatMap((each) => [...content.querySelectorAll(each)].filter((node) => node.getBoundingClientRect().bottom > line))
      anchors = [expanded, hit, ...below].flatMap((node) => node ? [{ node, top: offset(node) }] : [])
      reading = !state.isAtBottom && !atEnd()
    }
    // The hook hears a scroll a moment later than this does.
    const scrolled = () => {
      remember()
      setTimeout(() => { reading = !state.isAtBottom && !atEnd() }, 2)
    }
    const selectTable = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const table = event.target.closest('.chat-table, [aria-expanded]')
      if (table === expanded) return
      expanded = table
      remember()
    }
    const hold = () => {
      cancelAnimationFrame(frame)
      const anchor = anchors.find(({ node }) => content.contains(node))
      if (anchor && !state.isAtBottom) log.scrollTop += offset(anchor.node) - anchor.top
      frame = performance.now() < until ? requestAnimationFrame(hold) : 0
      remember()
    }
    const resize = new ResizeObserver(() => {
      const shrunk = content.offsetHeight < height
      height = content.offsetHeight
      if (log.clientWidth === width) {
        // Steps fold when a reply ends. The hook takes a shorter chat for one read to its end.
        if (shrunk && reading) {
          stopScroll()
          hold()
          if (atEnd()) stay()
        } else remember()
        return
      }
      width = log.clientWidth
      until = performance.now() + SETTLE_MS
      hold()
    })
    resize.observe(log)
    resize.observe(content)
    log.addEventListener('click', selectTable, true)
    log.addEventListener('scroll', scrolled, { passive: true })
    remember()
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      log.removeEventListener('click', selectTable, true)
      log.removeEventListener('scroll', scrolled)
    }
  }, [phone, state, scrollRef, contentRef, stopScroll, stay])
  const client = useQueryClient()
  useLayoutEffect(() => loaded ? undefined : onceLoaded({ client, images: () => [...contentRef.current?.querySelectorAll<HTMLImageElement>('img.h-auto') ?? []], done: () => {
    const log = scrollRef.current
    if (log && place !== undefined) log.scrollTop = place
    else if (state.isAtBottom) stay()
    setLoaded(true)
  } }), [loaded, client, contentRef, scrollRef, place, stay])
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (isAtBottom) return setAway(false)
    const timer = setTimeout(() => setAway(true), 150)
    return () => clearTimeout(timer)
  }, [isAtBottom])
  useLayoutEffect(() => {
    if (!sent) return
    if (glides && state.isAtBottom) void scrollToBottom({ animation: SEND, duration: HOLD_MS })
    else stay()
  }, [sent])
  const head = thread && thread.id !== bot.id
  const pane = useContext(InPane)
  const close = pane?.onClose
  const [deeper] = useState(() => !!pane && cameFrom(`${botPath({ botId: bot.id })}/threads/`))
  const toThread = deeper ? () => history.back() : undefined
  const source = head && messageSource(undefined, thread.origin)
  const title = thread ? <ThreadHead thread={thread} /> : 'Thread'
  const spaced = <span className="flex min-w-0 px-2">{title}</span>
  const retry = bot.applyError && !bot.applying && botState(bot) !== 'running' && <RetryApply bot={bot} />
  return <section data-thread-view data-pane={(pane && !phone) || undefined} className="group/drop relative flex min-w-0 flex-1 flex-col bg-canvas" {...fileDrop(thread?.root || thread?.parentId || thread?.archived || thread?.readOnly ? undefined : onFiles)}>
    {!covered && !pane && <><title>{`${bot.name} · OpenHut`}</title><BotFavicon bot={bot} dot={!!thread?.waiting} /></>}
    {phone ? <PageHeader className="still gap-1 pr-2 pl-4 [&>h2]:overflow-hidden"
      leading={<PhoneNav back onClick={toThread ?? close ?? back} />}
      title={head ? <>{retry}{spaced}</> : onTitle
        ? <Press className="flex h-11 min-w-0 items-center gap-2 rounded-lg px-1.5 text-ink" onClick={onTitle}><Face bot={bot} state={pose} size={28} /><span className="min-w-0 truncate text-base font-semibold">{bot.name}</span></Press>
        : retry || <span className="truncate">{bot.name}</span>}
      actions={!head && !pane && <span className="flex items-center">{working}<span className="flex h-11 items-center [&>*]:size-11">{tools}</span></span>} />
    : pane ? <PaneHead title={toThread ? spaced : title} onBack={toThread} enlarged={pane.enlarged} onEnlarge={pane.onEnlarge} onClose={pane.onClose}>{retry}</PaneHead> : <div className="@container still relative flex h-11 shrink-0 items-center gap-2 px-2">
      {retry}
      {head ? spaced : <PanelButton bot={bot} />}
      <span className="float ml-auto flex items-center gap-0.5">{working}{tools}</span>
    </div>}
    <div className="@container flex min-h-0 flex-1 flex-col phone:[container-type:normal]">
    <div className="relative flex min-h-0 flex-1 flex-col">
    {!loaded && <div className="absolute inset-0 flex flex-col overflow-hidden px-8 pt-5 pb-9 group-data-pane/drop:px-4 @max-md:px-4 phone:px-4 phone:pt-4"><ThreadSkeleton /></div>}
    <div ref={scrollRef} className={cn(!loaded && 'invisible', away ? 'fade-tb' : 'fade-t', 'flex flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain [overflow-anchor:none] px-8 pt-5 group-data-pane/drop:px-4 @max-md:px-4 [scrollbar-gutter:stable_both-edges] phone:px-4 phone:pt-4')} aria-live="polite" onWheel={({ deltaY }) => { if (deltaY < 0) stopScroll() }} onScroll={({ currentTarget: { scrollTop: top, scrollHeight: height, clientHeight: view } }) => {
        if (phone) pinned.current = height - view - top <= 2
        // Rows above are measured as they come into view, and the hook ignores scrolling while a size changes.
        // Moving up in a chat that kept its size is always the person.
        else if (top < was.current.top - 1 && height === was.current.height && view === was.current.view && height - view - top > AT_END_PX) stopScroll()
        was.current = { top, height, view }
      }}>
      <div ref={contentRef} className="mx-auto flex w-full max-w-[840px] flex-1 flex-col gap-5 phone:gap-4">{source && !(source.kind === 'Webhook' && source.name === thread.title) && <SourceLine source={source} title={thread.title} at={thread.createdAt} />}<PauseFollow value={pause}>{children}</PauseFollow></div>
    </div>
    <div className="relative h-0 px-8 phone:px-3"><div className="relative mx-auto max-w-[840px]">
      <Button variant="float" size="icon" round aria-label="Scroll to the latest message" aria-hidden={!away} tabIndex={away ? 0 : -1} title="Scroll to bottom" className={cn('absolute -top-12 left-1/2 -translate-x-1/2 transition-[opacity,scale] duration-150', !away && 'pointer-events-none scale-90 opacity-0')}
        onMouseDown={event => { if (phone) event.preventDefault() }} onClick={() => void scrollToBottom(instantMotion() ? 'instant' : undefined)}><I icon={ArrowDown02Icon} size={18} /></Button>
    </div></div>
    {float}
    </div>
    {thread?.id === bot.id && !pane && <StartFailure bot={bot} />}
    {!pane && <CreditAlert bot={bot} />}
    {composer}
    </div>
    <div aria-hidden className="pointer-events-none absolute inset-2 z-10 hidden place-items-center rounded-[10px] border border-dashed border-mid bg-canvas/90 text-sm text-ink group-data-dropping/drop:grid">Drop files to attach them</div>
  </section>
}

const InPane = createContext<PaneProps | undefined>(undefined)

export function ThreadPane({ covered, bot, threadId, asks, ...pane }: { covered: boolean; bot: Bot; threadId: string; asks: AskSlots } & PaneProps) {
  return <InPane value={pane}><div className={cn('flex min-h-0 min-w-0 flex-1', pane.still && 'pointer-events-none')}>
    <Chat covered={covered} bot={bot} threadId={threadId} asks={asks} />
  </div></InPane>
}

function useSeen({ covered, botId, threadId, count }: { covered: boolean; botId: string; threadId: string; count: number }) {
  useEffect(() => {
    if (covered) return
    const see = () => { if (document.visibilityState === 'visible') void seeThread({ botId, threadId }) }
    see()
    document.addEventListener('visibilitychange', see)
    return () => document.removeEventListener('visibilitychange', see)
  }, [covered, botId, threadId, count])
}

const seen = new Map<string, { sizes: VirtualItem[]; place?: number }>()
const seenAt = (id: string) => {
  const was = seen.get(id)
  return was && new URLSearchParams(location.search).has('ask') ? { sizes: was.sizes } : was
}
const MAX_RECENT_THREADS = 24

const sizeOf = (row: { kind: string; message?: { parts: readonly object[] } }) => row.message ? Math.min(1400, 56 + row.message.parts.reduce<number>((sum, part) => sum + ('text' in part && typeof part.text === 'string' ? part.text.length / 4 : 120), 0)) : 64

const isQuestion = (row: { kind: string; message?: { role: string } }) => row.message?.role === 'user'

// A reply holds every answer that joined it. Ids sort by time.
const holds = ({ first, last, id }: { first?: string; last?: string; id: string }) => !!first && !!last && first <= id && id <= last

type Entry = { at: number; key: string; size: number; id?: string; from?: string; apart: boolean }
type Jump = (id?: string) => boolean
type RenderRow = (at: number) => ReactNode

const MARK_TRIES = 30
const MARKED = { backgroundColor: 'var(--soft)', boxShadow: '0 0 0 8px var(--soft)' }

function mark({ box, index, tries }: { box: RefObject<HTMLElement | null>; index: number; tries: number }) {
  const row = box.current?.querySelector(`[data-index="${index}"]`)
  const said = row?.querySelector('.group\\/said') ?? row
  if (said) said.animate([{ ...MARKED, borderRadius: '4px' }, { ...MARKED, borderRadius: '4px', offset: 0.6 }, { borderRadius: '4px' }], 1600)
  else if (tries) requestAnimationFrame(() => mark({ box, index, tries: tries - 1 }))
}

// A scroll changes the visible range. Only build message elements for rows entering it.
const RowContent = memo(function RowContent({ at, render }: { at: number; render: RenderRow }) {
  return render(at)
})

function Rows({ id, jump, wanted, entries, children }: { id: string; jump: RefObject<Jump>; wanted?: string; entries: Entry[]; children: RenderRow }) {
  const pause = useContext(PauseFollow)
  const phone = useMedia(PHONE)
  const box = useRef<HTMLDivElement>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const [margin, setMargin] = useState(0)
  const [was] = useState(() => seenAt(id))
  const getItemKey = useCallback((at: number) => entries[at]!.key, [entries])
  const rows = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scroller,
    estimateSize: (at) => entries[at]!.size,
    getItemKey,
    gap: phone ? 20 : 24,
    overscan: phone ? 2 : 4,
    scrollMargin: margin,
    initialMeasurementsCache: was?.sizes,
    initialRect: { width: 0, height: innerHeight },
    initialOffset: was?.place ?? Number.MAX_SAFE_INTEGER,
  })
  useLayoutEffect(() => {
    const log = box.current?.closest<HTMLElement>('[aria-live]')
    if (!log || !box.current) return
    setMargin(box.current.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop)
    setScroller(log)
  }, [])
  useLayoutEffect(() => {
    if (!scroller) return
    scroller.scrollTop = was?.place ?? scroller.scrollHeight
    return () => {
      const { scrollTop, scrollHeight, clientHeight } = scroller
      seen.delete(id)
      seen.set(id, { sizes: rows.takeSnapshot(), place: scrollHeight - clientHeight - scrollTop > AT_END_PX ? scrollTop : undefined })
      if (seen.size > MAX_RECENT_THREADS) seen.delete(seen.keys().next().value!)
    }
  }, [scroller])
  useLayoutEffect(() => {
    jump.current = (target) => {
      if (!target) {
        scroller?.scrollTo({ top: scroller.scrollHeight })
        return true
      }
      const index = entries.findIndex((each) => each.id === target || (each.id !== each.from && holds({ first: each.from, last: each.id, id: target })))
      if (index < 0) return false
      pause?.(true)
      rows.scrollToIndex(index, { align: 'center' })
      mark({ box, index, tries: MARK_TRIES })
      return true
    }
  })
  const items = rows.getVirtualItems()
  useEffect(() => {
    if (scroller && wanted && !items.some((item) => entries[item.index]?.id === wanted)) jump.current(wanted)
  }, [scroller, wanted])
  const total = rows.getTotalSize()
  return <div ref={box} className="flex shrink-0 flex-col gap-6 empty:-mt-5 phone:gap-5 phone:empty:-mt-4" style={{ paddingTop: (items[0]?.start ?? margin) - margin, paddingBottom: total - ((items.at(-1)?.end ?? margin) - margin) }}>
    {items.map((item) => <div key={item.key} data-index={item.index} ref={rows.measureElement} className={cn('flex flex-col gap-5 phone:gap-4', entries[item.index]!.apart && 'pt-4')}><RowContent at={entries[item.index]!.at} render={children} /></div>)}
  </div>
}
