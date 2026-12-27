import { toast } from 'sonner'
import { navigate, useSearch } from '@/lib/router'
import { botPath, threadRoute } from '@/config/paths'
import { botActivity } from '@openhut/common/threads/activity.ts'
import { useBotsLive } from '@/db/presence'
import { CreditAlert } from '@/components/credit-alert'
import { PageHeader } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { createContext, Fragment, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useChat } from '@ai-sdk/react'
import { useVirtualizer, type VirtualItem } from '@tanstack/react-virtual'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { threadKey } from '@/lib/query-keys'
import { Orb } from './orb'
import { ArrowDown02Icon } from '@hugeicons/core-free-icons'
import { openhut } from '@/lib/openhut'
import { CODER_LOOK, type Bot } from '@openhut/common/bots/bot.ts'
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert'
import { Button, Press } from '@/components/ui/button'
import { LoadError } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import type { PaneProps } from '@/components/split-panel'
import { PaneHead } from '@/components/window'
import { useMe } from '@/db/people'
import { shownTitle } from '@/features/threads/thread-row'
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
import { useSettleChat, seeThread, threadPath, useThread, touchThread, useChatTasks, useThreads, type ThreadWithMessages, threadQuery } from '@/db/threads'
import { stopThread, useRetryReply } from '@/features/threads/api/threads'
import { saidAfter } from '@/features/threads/said-after'
import { CardReply } from '@/features/threads/components/card'
import { Feedback } from '@/components/feedback'
import { plainError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { useAsks } from '@/db/asks'
import { BotFavicon } from '@/features/threads/components/bot-favicon'
import { PauseFollow } from '@/features/threads/components/work'
import { useStickToBottom } from 'use-stick-to-bottom'
import { onceLoaded } from '@/lib/loaded'
import { useBotPose, useJoinThread, usePresence } from '@/db/presence'
import { doneText } from '@/features/threads/components/webhook-setup-card'
import { webhookOf } from '@/features/threads/components/webhook-message'
import { MessageThread, TaskHistory } from '@/features/threads/components/message-thread'
import { StoppedLine, ChatAsks, ChatFiles, Day, Message, changesOf, workOf, uiMessageOf, type BotMessage, type AskSlots } from '@/features/threads/components/messages'
import { Composer, ComposerSkeleton, SettleChat } from '@/features/threads/components/composer'
import { useAttachments, fileDrop } from '@/features/threads/components/file-drop'
import { retryableReply } from '@/features/threads/retry'
import { withRunResults } from '@/features/threads/run-activity'
import { asCoder, coderOf, continuesReply, sentAt, deliveryOf, messageRef, queuedDelivery, senderOf, threadRows } from '@/features/threads/rows'
import { pendingStep, shouldResume, unsavedReply } from '@/features/threads/wake'
import { LinkLine, PlanCard } from '@/features/threads/components/progress-bar'
import { Skeleton } from '@/components/ui/skeleton'
import { OpenTasks } from '@/features/threads/components/open-tasks'
import { ThreadHead, ThreadAction, ContinueBar, PanelButton } from '@/features/threads/components/thread-head'
import { ChatEmpty, Welcome, StartFailure } from '@/features/threads/components/chat-empty'

export function Chat({ covered = false, bot, threadId, asks, actions, float, tools: after, onTitle }: { covered?: boolean; bot: Bot; threadId: string; asks: AskSlots; actions?: ReactNode; float?: ReactNode; tools?: ReactNode; onTitle?: () => void }) {
  const tools = <>{actions}{after}</>
  const thread = useThread({ botId: bot.id, threadId })
  const shown = useLast(thread.data)
  const tasks = useChatTasks(bot.id, threadId === bot.id, shown?.tasks)
  const asksIn = !useAsks(bot.id).isPending
  if (!shown || shown.id !== threadId || !asksIn || tasks.loading) return <ChatFrame covered={covered} child={threadId !== bot.id} bot={bot} tools={tools} onTitle={onTitle} composer={<ComposerSkeleton />}>{thread.error ? <LoadError of={thread} className="m-auto" /> : <ThreadSkeleton />}</ChatFrame>
  return <ThreadView tasks={tasks.byRoot} covered={covered} key={shown.id} thread={shown} fetchedAt={thread.dataUpdatedAt} bot={bot} asks={asks} actions={actions} float={float} tools={after} onTitle={onTitle} />
}

function ThreadSkeleton() {
  return <div aria-hidden className="mx-auto mt-auto flex w-full max-w-[840px] flex-col gap-5 pb-2 phone:gap-4">
    <Skeleton className="ml-auto h-10 w-[42%] rounded-xl" />
    <div className="flex flex-col gap-2.5"><Skeleton className="h-3.5 w-[78%]" /><Skeleton className="h-3.5 w-[92%]" /><Skeleton className="h-3.5 w-[56%]" /></div>
    <Skeleton className="ml-auto h-10 w-[28%] rounded-xl" />
    <div className="flex flex-col gap-2.5"><Skeleton className="h-3.5 w-[86%]" /><Skeleton className="h-3.5 w-[64%]" /></div>
  </div>
}

function ThreadView({ tasks, covered, thread, fetchedAt, bot, asks, actions, float, tools, onTitle }: { tasks: ReturnType<typeof useChatTasks>['byRoot']; covered: boolean; thread: ThreadWithMessages; fetchedAt: number; bot: Bot; asks: AskSlots; actions: ReactNode; float: ReactNode; tools: ReactNode; onTitle?: () => void }) {
  const coder = coderOf(thread.messages)
  const foreground = useRef(!covered)
  useLayoutEffect(() => {
    foreground.current = !covered
    return () => { foreground.current = false }
  }, [covered])
  const [target, setTarget] = useState<string>()
  const search = useSearch()
  const mainPath = botPath({ botId: bot.id })
  useEffect(() => {
    const id = new URLSearchParams(search).get('task')
    if (thread.id !== bot.id || !id || covered) return
    setTarget(id === bot.id ? undefined : id)
    navigate(mainPath, true)
  }, [search, thread.id, bot.id, covered, mainPath])
  const tagged = useRef<string[]>([])
  const activeTurn = useRef(thread.activeTurn)
  activeTurn.current = thread.activeTurn
  const transport = useMemo(() => new TurnTransport<BotMessage>({
    threadId: thread.id,
    activeTurn: () => activeTurn.current,
    api: `${threadPath(thread.id)}/messages`,
    fetch: (url, init) => openhut.fetch({ path: String(url), init }),
    prepareSendMessagesRequest: ({ messages, trigger, messageId }) => {
      const people = tagged.current
      tagged.current = []
      return { body: { trigger, message: trigger === 'submit-message' ? messages.at(-1) : undefined, ...(trigger === 'regenerate-message' && messageId ? { messageId } : {}), ...(people.length ? { people } : {}) } }
    },
  }), [thread.id, bot.id])
  const [status, setStatus] = useState('')
  const stored = useMemo(() => thread.messages.map(uiMessageOf), [thread.messages])
  const results = useMemo(() => thread.id === bot.id ? undefined : withRunResults(stored, thread.lead), [stored, thread.id, bot.id, thread.lead])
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
  const [stopping, setStopping] = useState<{ partial?: BotMessage }>()
  const idle = !thread.activeTurn && thread.turns.length === 0
  useEffect(() => { if (idle) setStopping(undefined) }, [idle, fetchedAt])
  const coderReply = coder && thread.activeWork && !thread.activeTurn && !thread.archived
    ? [...stored].reverse().find(message => message.role === 'assistant' && !(message.metadata as { notice?: boolean } | undefined)?.notice) : undefined
  const running = (coderReply?.metadata as { working?: boolean } | undefined)?.working === true
  const busy = !stopping && (streaming || !idle || running || retrying > 0 || retryReply.isPending)
  const refresh = () => client.invalidateQueries({ queryKey: threadKey(thread.id) })
  const stop = useMutation({
    mutationFn: (only?: string) => stopThread({ botId: bot.id, threadId: thread.id, only }),
    onError: () => setStopping(undefined),
    onSettled: refresh,
  })
  const stopAll = () => {
    // The SDK can clear its tail before the stopped reply reaches the cache.
    setStopping({ partial: tailLive?.parts.some((part) => part.type !== 'step-start') ? tailLive : undefined })
    void chat.stop()
    stop.mutate(undefined)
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
    const empty = !message.parts.some((part) => part.type !== 'step-start')
    if (!(retryableReply(message) || empty || message.id === thread.messages.at(-1)?.id)) return undefined
    return () => {
      const botId = typeof (message.metadata as { agentId?: unknown } | undefined)?.agentId === 'string' ? String((message.metadata as { agentId: string }).agentId) : thread.lead
      flushSync(() => setRetrying((count) => count + 1))
      const sent = retryMessage(message.id).finally(() => { retries.current.delete(message.id); setRetrying((count) => count - 1) })
      retries.current.set(message.id, { agentId: botId, sent })
      return sent
    }
  }
  useJoinThread(covered ? undefined : thread.id)
  const user = useMe().data?.user
  const me = user?.email ?? ''
  useEffect(() => {
    if (ready && chat.messages !== stored && (!thread.activeTurn || completed.current !== thread.activeTurn)) chat.setMessages(stored)
  }, [stored, thread.activeTurn])
  useEffect(() => {
    const id = thread.activeTurn
    if (covered || !ready || !id || stopping || !shouldResume({ turn: id, completed: completed.current, resuming: resuming.current, stored: storedIds })) return
    resuming.current = id
    void chat.resumeStream().finally(() => { if (resuming.current === id) resuming.current = null })
  }, [covered, thread.activeTurn, fetchedAt, ready, stopping])
  useSeen({ covered, botId: bot.id, threadId: thread.id, count: thread.messages.length })
  type Queued = { message: BotMessage; people: string[]; sent: AbortController; problem?: 'failed' | 'unknown' | 'checking' }
  const [sentNow, setSentNow] = useState<Set<string>>(new Set())
  const [queued, setQueued] = useState<Queued[]>([])
  useEffect(() => {
    const refs = new Set(thread.messages.map(messageRef))
    const landed = queued.filter((each) => refs.has(each.message.id))
    for (const each of landed) each.sent.abort()
    if (landed.length) setQueued((list) => list.filter((each) => !landed.includes(each)))
  }, [thread.messages])
  const mark = (item: Queued, problem?: Queued['problem']) => setQueued((list) => list.map((each) => each.sent === item.sent ? { ...each, problem } : each))
  const check = async (item: Queued) => {
    setSentNow((done) => {
      const next = new Set(done)
      next.delete(item.message.id)
      return next
    })
    mark(item, 'checking')
    const latest = await client.fetchQuery({ ...threadQuery({ botId: bot.id, threadId: thread.id }), staleTime: 0 }).catch(() => undefined)
    const status = queuedDelivery({ messages: latest?.messages, ref: item.message.id })
    if (status === 'sent') setQueued((list) => list.filter((each) => each.sent !== item.sent))
    else mark(item, status)
  }
  const post = (item: Queued) => {
    const { message, people, sent } = item
    mark(item)
    void openhut.fetch({ path: `${threadPath(thread.id)}/messages`, init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trigger: 'submit-message', message, ...(people.length ? { people } : {}) }), signal: sent.signal } })
      .then((response) => response.ok ? refresh() : check(item), () => { if (!sent.signal.aborted) return check(item) })
  }
  const queue = (input: Pick<Queued, 'message' | 'people'>) => {
    const item = { ...input, sent: new AbortController() }
    setQueued((list) => [...list, item])
    post(item)
  }
  const [sent, setSent] = useState(0)
  const send = (text: string, people: string[] = []) => {
    if (!foreground.current) return
    if (stop.isError) stop.reset()
    if (steer.isError) steer.reset()
    setRetryErrors([])
    // A coder detail is openable, but must never enter the ordinary thread list.
    if (coder) void refresh()
    else touchThread(thread)
    setSent((count) => count + 1)
    const files = attachments.items.flatMap(({ file }) => file ? [{ type: 'file' as const, mediaType: file.mediaType, filename: file.name, url: file.path }] : [])
    attachments.clear()
    if (busy) return queue({ message: { id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, role: 'user', metadata: target ? { taskId: target } : undefined, parts: [{ type: 'text', text }, ...files] }, people })
    tagged.current = people
    void chat.sendMessage({ text, ...files.length && { files }, ...target && { metadata: { taskId: target } } })
  }
  const retry = () => void (thread.activeTurn ? chat.resumeStream() : chat.regenerate())
  const tail = chat.messages.at(-1)
  const answered = stored.at(-1)?.role === 'assistant'
  useEffect(() => { if (streaming && idle && tail?.role === 'assistant' && storedIds.has(tail.id)) void chat.stop() }, [fetchedAt, idle])
  const tailLive = (streaming || !answered || tail?.id === thread.activeTurn || tail?.id === completed.current) && tail?.role === 'assistant' ? unsavedReply(tail, storedIds) : undefined
  const live = stopping ? unsavedReply(stopping.partial, storedIds) : tailLive
  const optimistic = chat.messages.filter((message) => message.role === 'user').slice(stored.filter((message) => message.role === 'user').length)
  const bots = useBots().data
  const rows = threadRows({ stored, live, runId: running ? coderReply?.id : undefined, optimistic, queued: queued.map((each) => each.message), lead: thread.lead, turns: stopping ? [] : thread.turns, busy })
  const problems = new Map(queued.filter((item) => item.problem).map((item) => [item.message.id, item]))
  const waiting = rows.flatMap((row) => row.kind === 'message' && row.queued && !problems.has(messageRef(row.message)) && deliveryOf(row.message, true, sentNow.has(messageRef(row.message))) === 'queued' ? [messageRef(row.message)] : [])
  const cutting = rows.some((row) => row.kind === 'message' && row.queued && !problems.has(messageRef(row.message)) && deliveryOf(row.message, true, sentNow.has(messageRef(row.message))) === 'steering')
  const steer = useMutation({
    mutationFn: (_keys: string[]) => stopThread({ botId: bot.id, threadId: thread.id, keep: true }),
    onError: (_error, keys) => setSentNow((done) => new Set([...done].filter((key) => !keys.includes(key)))),
    onSettled: refresh,
  })
  const sendNow = () => {
    const keys = waiting
    setSentNow((done) => new Set([...done, ...keys]))
    steer.mutate(keys)
  }
  const shown = rows.flatMap((row) => row.kind === 'message' && !row.queued ? [row.message] : [])
  const positions = new Map(shown.map((message, index) => [message, index]))
  const last = shown.at(-1)
  const streamFailure = chat.error && !busy && last?.role === 'assistant' ? plainError(chat.error.message) : undefined
  const mine = [...shown].reverse().find((message) => message.role === 'user' && !webhookOf(message.metadata) && (senderOf({ message, people: user ? [user] : [] }) ?? me) === me)
  const said = saidAfter(shown)
  const setupsDone = ({ message, index }: { message: BotMessage; index: number }) => message.parts.some((part) => part.type === 'data-webhook-setup' && said(index, doneText(part.data)))
  const livePresence = usePresence(thread.id).agent
  const threads = useThreads()
  const board = useBotsLive().get(bot.id)
  const work = botActivity(bot.id, board, threads.data ?? [])
  useEffect(() => {
    if (thread.id !== bot.id) return
    const latest = thread.messages.at(-1)?.metadata as { taskId?: string } | undefined
    if (latest?.taskId) void client.invalidateQueries({ queryKey: ['history', latest.taskId] })
  }, [client, thread.id, bot.id, thread.messages])
  const selected = threads.data?.find(t => t.id === target && t.agentId === bot.id)
  const nameOf = (id: string) => bots?.find((each) => each.id === id)?.name
  const lead = nameOf(thread.lead)
  const phone = useMedia(PHONE)
  const many = thread.members.length > 1 && lead ? (phone ? `Message ${lead}` : `Message ${lead}, or tag a bot with @`) : undefined
  const inThread = thread.id === bot.id ? many : lead && thread.members.length === 1 ? `Reply to ${lead}` : 'Reply in thread'
  const placeholder = coder ? `Message ${CODER_LOOK[coder].name}` : inThread
  const stopOne = thread.members.length > 1 ? (only: string) => {
    const pending = [...retries.current.values()].filter((each) => each.agentId === only).map((each) => each.sent)
    return Promise.all(pending).then(() => stop.mutate(only))
  } : undefined
  const acts = useRef({ retryFor, stopOne, sendNow, send })
  acts.current = { retryFor, stopOne, sendNow, send }
  const onRetryRow = useCallback((message: BotMessage) => acts.current.retryFor(message)?.(), [])
  const onStopRow = useCallback((only: string) => acts.current.stopOne?.(only), [])
  const onSendNow = useCallback(() => acts.current.sendNow(), [])
  const onCardReply = useCallback((text: string) => { acts.current.send(text); return true }, [])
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
  const placeOf = (iso?: string) => {
    const time = Date.parse(iso ?? '') || Infinity
    for (let at = rows.length - 1; at >= 0; at--) {
      const row = rows[at]
      if (row.kind !== 'pending' && !row.queued && sentAt(row.message.id) <= time) return at
    }
    return -1
  }
  const plan = progress?.steps.length ? placeOf(progress.at) : -1
  const links = progress?.links.map((link) => ({ link, at: placeOf(link.at) })) ?? []
  const settleChat = useSettleChat(bot.id)
  const lastId = thread.messages.at(-1)?.id
  const settle = thread.id === bot.id && bot.canEdit && lastId && <SettleChat
    disabled={busy || !!stopping || !!queued.length || !!thread.activeWork || attachments.uploading || settleChat.isPending}
    onSettle={() => settleChat.mutate(lastId, {
      onSuccess: saved => {
        chat.clearError()
        setTarget(undefined)
        toast('Chat settled', { action: { label: 'View chat', onClick: () => navigate(threadRoute({ botId: bot.id, threadId: saved.id })) } })
      },
      onError: error => toast.error(plainError(error.message)),
    })} />
  const [offline, setOffline] = useState(!navigator.onLine)
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine)
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync) }
  }, [])
  const codingTask = thread.root && thread.source === 'app' && !!thread.replyCoders?.length
  const feedback = <div className="mx-auto w-full max-w-[904px] px-8 phone:px-3">
    {offline && <span role="status" className="text-caption text-mute">Offline</span>}
    {target && <Press className="max-w-full truncate py-2 text-caption text-body" onClick={() => setTarget(undefined)} aria-label="Clear task">Private · {selected?.title || 'Task unavailable'} ×</Press>}
    <Feedback error={stop.error} message={`Couldn’t confirm the stop${stop.variables ? ` for ${nameOf(stop.variables) ?? 'this bot'}` : ''}. Check the latest reply and try again.`} />
    <Feedback error={retryErrors.length} message="Couldn’t retry the reply. Check the latest message and try again." />
    <Feedback error={steer.error} message="Couldn’t confirm the interruption. Check queued messages before trying again." />
  </div>
  return <ChatAsks value={asks}><ChatFiles value={files}><CardReply value={thread.readOnly ? undefined : onCardReply}><ChatFrame live={busy} covered={covered} bot={bot} thread={thread} sent={sent} float={float} tools={<>{actions}{tools}</>} onTitle={onTitle} onFiles={attachments.add} composer={<>{thread.id === bot.id && feedback}{thread.root || thread.parentId ? busy && <div className="flex min-w-0 items-center gap-2 border-t border-hair px-4 py-3 text-caption text-body">
      {codingTask && <><Orb state="working" size={16} /><span role="status" className="shimmer truncate">Working</span></>}
      <Button variant="action" className="ml-auto" onClick={stopAll}>Stop task</Button>
    </div> : thread.readOnly ? <ContinueBar thread={thread} /> : <Composer covered={covered} bot={bot} threadId={thread.id} busy={busy} quiet={!chat.messages.length} attachments={attachments} settle={settle} placeholder={placeholder} replyTo={thread.id !== bot.id ? shownTitle(thread.title) : undefined} members={thread.members} onSend={send} onStop={stopAll} />}</>}>
    {codingTask ? null : rows.length ? <>
      {thread.id === bot.id && <><Welcome bot={bot} /><Day iso={thread.updatedAt} /></>}
      <Rows id={thread.id} entries={rows.flatMap((row, at) => {
        if (row.kind === 'message' && row.message.role === 'user' && (thread.parentId || (thread.root && at === 0))) return []
        if (row.kind === 'pending' && row.agentId !== bot.id && !bots?.some((each) => each.id === row.agentId)) return []
        const key = row.kind === 'message' && row.message.role === 'user' ? `user-${messageRef(row.message)}` : `row-${at}`
        return [{ at, key, size: sizeOf(row) }]
      })}>{(at) => {
        const row = rows[at]!
        if (row.kind === 'pending') {
          const watched = livePresence.agentId === row.agentId && livePresence.state !== 'idle'
          return <Fragment>{[]}<Message bot={bot} thread={thread} message={asCoder({ id: `pending-${row.agentId}`, role: 'assistant', parts: [], metadata: { agentId: row.agentId } }, coder)} seen={false} step={pendingStep({ queued: row.state === 'queued', watched, status: thread.computerStarting ? 'Starting computer…' : status })} live onStop={stopOne && onStopRow} />{[]}</Fragment>
        }
        const ref = messageRef(row.message)
        const delivery = deliveryOf(row.message, !!row.queued, sentNow.has(ref))
        const problem = row.queued && problems.get(ref)
        if (problem) return <div className="flex flex-col gap-1">
          <Message bot={bot} thread={thread} message={row.message} seen={false} entering={false} live={false} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {problem.problem === 'checking' && <Feedback message="Checking delivery…" />}
            <Feedback error={problem.problem === 'unknown'} message="Couldn’t check delivery. Check again before resending." />
            <Feedback error={problem.problem === 'failed'} message="Not sent. Try again." />
            {problem.problem === 'unknown' && <Button size="sm" variant="secondary" onClick={() => void check(problem)}>Check again</Button>}
            {problem.problem === 'failed' && !thread.readOnly && <Button size="sm" variant="secondary" onClick={() => post(problem)}>Resend</Button>}
            <Button size="sm" variant="ghost" onClick={() => setQueued((list) => list.filter((item) => item !== problem))}>Dismiss</Button>
          </div>
        </div>
        if (row.queued) return <Fragment>{[]}<Message bot={bot} thread={thread} message={row.message} seen={false} delivery={delivery} entering live={false} onSendNow={!coder && !thread.readOnly && ref === waiting.at(-1) ? onSendNow : undefined} />{[]}</Fragment>
        const message = row.message
        const index = positions.get(message)
        if (index === undefined) return null
        const continued = thread.id !== bot.id && continuesReply(rows[at - 1], message, thread.lead)
        const shownMessage = <Message continued={continued} delivery={delivery} bot={bot} thread={thread} message={retries.current.has(message.id) ? { ...message, parts: [] } : row.live ? asShown(message) : results?.get(message) ?? message} done={setupsDone({ message, index })} seen={message === mine} entering={optimistic.includes(message)} live={(row.live && !stopping && !cutting) || retries.current.has(message.id)} step={row.live && !cutting && status ? status : retries.current.has(message.id) ? 'Thinking' : undefined} failure={message === last && streamFailure ? streamFailure : undefined} onRetry={!thread.parentId && !thread.root && !row.live && !retries.current.has(message.id) && retryFor(message) ? onRetryRow : undefined} onStop={stopOf({ message, going: (row.live && !cutting) || retries.current.has(message.id) })} />
        return <Fragment>{(thread.id === bot.id || thread.savedChat) && !row.live ? <MessageThread thread={tasks.get(message.id)} bot={bot} message={message} select={setTarget}>{shownMessage}</MessageThread> : shownMessage}{links.filter((each) => each.at === at).map(({ link }) => <LinkLine main={thread.id === bot.id} key={link.url} link={link} />)}{at === plan && progress && <PlanCard main={thread.id === bot.id} progress={progress} />}</Fragment>
      }}</Rows>
    </> : thread.id === bot.id && <ChatEmpty bot={bot} />}
    {(last?.role === 'user' && (stopping || (!busy && stopped))) && <StoppedLine main={thread.id === bot.id} onRetry={thread.root || thread.parentId || thread.readOnly || !stopped || stopping ? undefined : () => retryMessage(stopped.id)} />}
    {thread.root && <TaskHistory bot={bot} thread={thread} />}
    {codingTask && progress?.links.map(link => <LinkLine main key={link.url} link={link} />)}
    <asks.Pending bot={bot} threadId={thread.id} shown={new Set(shown.flatMap(changesOf))} />
    {thread.id === bot.id && !busy && !offline && <OpenTasks bot={bot} items={work.items} />}
    {chat.error && !busy && !streamFailure && !(last && workOf(last)?.error) && <Alert variant="destructive" className={thread.id === bot.id ? 'w-auto' : 'ml-10 w-auto'}><AlertDescription className="pr-24">{plainError(chat.error.message)}</AlertDescription><AlertAction><Button variant="secondary" size="sm" onClick={retry}>Try again</Button></AlertAction></Alert>}
  </ChatFrame></CardReply></ChatFiles></ChatAsks>
}

const STREAM_THROTTLE_MS = 50

const READING_LINE_PX = 48
const SETTLE_MS = 120

function ChatFrame({ live = false, covered = false, child = false, bot, thread, composer, float, tools, onTitle, onFiles, sent, children }: { live?: boolean; covered?: boolean; child?: boolean; bot: Bot; thread?: ThreadWithMessages; composer?: ReactNode; float?: ReactNode; tools?: ReactNode; onTitle?: () => void; onFiles?: (files: File[]) => void; sent?: number; children: ReactNode }) {
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const pose = useBotPose(bot)
  const { scrollRef, contentRef, isAtBottom, scrollToBottom, stopScroll, state } = useStickToBottom({ initial: 'instant', resize: live && !phone && !instantMotion() ? 'smooth' : 'instant' })
  const pinned = useRef(true)
  // The stick-to-bottom hook observes messages, but the keyboard can resize the viewport.
  const followLatest = useCallback(() => {
    if (phone ? pinned.current : state.isAtBottom) void scrollToBottom({ animation: 'instant' })
  }, [phone, state, scrollToBottom])
  useLayoutEffect(() => {
    if (!scrollRef.current) return
    const resize = new ResizeObserver(followLatest)
    resize.observe(scrollRef.current)
    return () => resize.disconnect()
  }, [scrollRef, followLatest])
  // Keep readers on the same line while the split changes the wrapping width.
  // Rows are measured again a frame later, so the line is held until they settle.
  // A pinned chat remains owned by useStickToBottom.
  useLayoutEffect(() => {
    const log = scrollRef.current
    const content = contentRef.current
    if (phone || !log || !content) return
    let width = log.clientWidth
    let anchor: { node: Element; top: number } | undefined
    let expanded: Element | null = null
    let frame = 0
    let until = 0
    const offset = (node: Element) => node.getBoundingClientRect().top - log.getBoundingClientRect().top
    const remember = () => {
      if (frame || log.clientWidth !== width || !log.checkVisibility({ visibilityProperty: true })) return
      const box = log.getBoundingClientRect()
      const table = expanded?.getBoundingClientRect()
      if (!table || table.bottom <= box.top || table.top >= box.bottom) expanded = null
      const line = box.top + READING_LINE_PX
      // In the gap between messages the hit target is the entire virtual list.
      // Use the following row instead. An expanded table takes priority while visible.
      const node = expanded ?? document.elementsFromPoint(box.left + box.width / 2, line).find(each => content.contains(each) && each.closest('[data-index]'))
        ?? [...content.querySelectorAll('[data-index]')].find(row => row.getBoundingClientRect().bottom > line)
      anchor = node && { node, top: offset(node) }
    }
    const selectTable = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const table = event.target.closest('.chat-table')
      if (table === expanded) return
      expanded = table
      remember()
    }
    const hold = () => {
      if (anchor && !state.isAtBottom && content.contains(anchor.node)) log.scrollTop += offset(anchor.node) - anchor.top
      frame = performance.now() < until ? requestAnimationFrame(hold) : 0
      remember()
    }
    const resize = new ResizeObserver(() => {
      if (log.clientWidth === width) return
      width = log.clientWidth
      until = performance.now() + SETTLE_MS
      cancelAnimationFrame(frame)
      hold()
    })
    resize.observe(log)
    log.addEventListener('click', selectTable, true)
    log.addEventListener('scroll', remember, { passive: true })
    remember()
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      log.removeEventListener('click', selectTable, true)
      log.removeEventListener('scroll', remember)
    }
  }, [phone, state, scrollRef, contentRef])
  const client = useQueryClient()
  const [loaded, setLoaded] = useState(!thread)
  useLayoutEffect(() => loaded ? undefined : onceLoaded({ client, images: () => [...contentRef.current?.querySelectorAll<HTMLImageElement>('img.h-auto') ?? []], done: () => {
    const log = scrollRef.current
    if (log) log.scrollTop = log.scrollHeight
    setLoaded(true)
  } }), [loaded, client, contentRef, scrollRef])
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (isAtBottom) return setAway(false)
    const timer = setTimeout(() => setAway(true), 150)
    return () => clearTimeout(timer)
  }, [isAtBottom])
  useLayoutEffect(() => {
    if (sent) void scrollToBottom('instant')
  }, [sent, scrollToBottom])
  const head = thread && thread.id !== bot.id
  const pane = useContext(InPane)
  const close = pane?.onClose
  const source = head && messageSource(undefined, thread.origin)
  const title = thread ? <ThreadHead thread={thread} phone={phone} /> : 'Thread'
  const action = head && !thread.parentId && <ThreadAction thread={thread} onDone={close} />
  const retry = bot.applyError && !bot.applying && botState(bot) !== 'running' && <RetryApply bot={bot} />
  return <section data-thread-view className="flex min-w-0 flex-1 flex-col bg-canvas" {...fileDrop(thread?.root || thread?.parentId ? undefined : onFiles)}>
    {!covered && !pane && <><title>{`${bot.name} · OpenHut`}</title><BotFavicon bot={bot} dot={!!thread?.waiting} /></>}
    {phone ? <PageHeader className="still gap-1 pr-2 pl-4 [&>h2]:overflow-hidden"
      leading={<PhoneNav back label={close || child || head ? 'Back' : 'All bots'} onClick={close ?? back} />}
      title={head ? <>{retry}{title}</> : onTitle
        ? <Press className="flex h-11 min-w-0 items-center gap-2 rounded-lg px-1.5 text-ink" onClick={onTitle}><Face bot={bot} state={pose} size={28} /><span className="flex min-w-0 flex-col items-start"><span className="text-xs font-medium text-mute">Main chat</span><span className="max-w-full truncate text-base font-semibold">{bot.name}</span></span></Press>
        : retry || <span className="truncate">{bot.name}</span>}
      actions={head ? action : !pane && <span className="flex h-11 items-center [&>*]:size-11">{tools}</span>} />
    : pane ? <PaneHead title={title} enlarged={pane.enlarged} onEnlarge={pane.onEnlarge} onClose={pane.onClose}>{retry}{action}</PaneHead> : <div className="still relative flex h-11 shrink-0 items-center gap-2 px-2">
      {retry}
      {head ? title : <PanelButton bot={bot} />}
      <span className="float ml-auto flex items-center gap-0.5">{tools}</span>
    </div>}
    <div className="@container flex min-h-0 flex-1 flex-col phone:[container-type:normal]">
    <div className="relative flex min-h-0 flex-1 flex-col">
    {!loaded && <div className="absolute inset-0 flex flex-col overflow-hidden px-8 pt-5 pb-5 phone:px-4 phone:pt-1"><ThreadSkeleton /></div>}
    <div ref={scrollRef} className={cn(!loaded && 'invisible', away ? 'fade-tb' : 'fade-t', 'flex flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain [overflow-anchor:none] px-8 pt-5 pb-5 [scrollbar-gutter:stable_both-edges] phone:px-4 phone:pt-1')} aria-live="polite" onWheel={({ deltaY }) => { if (deltaY < 0) stopScroll() }} onScroll={({ currentTarget }) => {
        if (phone) pinned.current = currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop <= 2
      }}>
      <div ref={contentRef} className="mx-auto flex w-full max-w-[840px] flex-1 flex-col gap-5 phone:gap-4">{source && <SourceLine source={source} title={thread.title} at={thread.createdAt} />}<PauseFollow value={stopScroll}>{children}</PauseFollow></div>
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

const seen = new Map<string, VirtualItem[]>()
const MAX_RECENT_THREADS = 24

const sizeOf = (row: { kind: string; message?: { parts: readonly object[] } }) => row.message ? Math.min(1400, 56 + row.message.parts.reduce<number>((sum, part) => sum + ('text' in part && typeof part.text === 'string' ? part.text.length / 4 : 120), 0)) : 64

type Entry = { at: number; key: string; size: number }
type RenderRow = (at: number) => ReactNode

// A scroll changes the visible range. Only build message elements for rows entering it.
const RowContent = memo(function RowContent({ at, render }: { at: number; render: RenderRow }) {
  return render(at)
})

function Rows({ id, entries, children }: { id: string; entries: Entry[]; children: RenderRow }) {
  const phone = useMedia(PHONE)
  const box = useRef<HTMLDivElement>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const [margin, setMargin] = useState(0)
  const [was] = useState(() => seen.get(id))
  const getItemKey = useCallback((at: number) => entries[at]!.key, [entries])
  const rows = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scroller,
    estimateSize: (at) => entries[at]!.size,
    getItemKey,
    gap: phone ? 20 : 24,
    overscan: phone ? 2 : 4,
    scrollMargin: margin,
    initialMeasurementsCache: was,
    initialRect: { width: 0, height: innerHeight },
    initialOffset: Number.MAX_SAFE_INTEGER,
  })
  useLayoutEffect(() => {
    const log = box.current?.closest<HTMLElement>('[aria-live]')
    if (!log || !box.current) return
    setMargin(box.current.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop)
    setScroller(log)
  }, [])
  useLayoutEffect(() => {
    if (!scroller) return
    scroller.scrollTop = scroller.scrollHeight
    return () => {
      seen.delete(id)
      seen.set(id, rows.takeSnapshot())
      if (seen.size > MAX_RECENT_THREADS) seen.delete(seen.keys().next().value!)
    }
  }, [scroller])
  const items = rows.getVirtualItems()
  const total = rows.getTotalSize()
  return <div ref={box} className="flex shrink-0 flex-col gap-6 phone:gap-5" style={{ paddingTop: (items[0]?.start ?? margin) - margin, paddingBottom: total - ((items.at(-1)?.end ?? margin) - margin) }}>
    {items.map((item) => <div key={item.key} data-index={item.index} ref={rows.measureElement} className="flex flex-col gap-5 phone:gap-4"><RowContent at={entries[item.index]!.at} render={children} /></div>)}
  </div>
}
