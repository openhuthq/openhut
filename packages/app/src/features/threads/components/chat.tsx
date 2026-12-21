import { CreditAlert } from '@/components/credit-alert'
import { PageHeader } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { createContext, Fragment, memo, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import * as z from 'zod/mini'
import { useChat } from '@ai-sdk/react'
import { useVirtualizer, type VirtualItem } from '@tanstack/react-virtual'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { threadKey } from '@/lib/query-keys'
import { ArrowDown02Icon, ArrowLeft01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { openhut } from '@/lib/openhut'
import { CODER_LOOK, type Bot } from '@openhut/common/bots/bot.ts'
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert'
import { Button, Press } from '@/components/ui/button'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { PaneHead } from '@/components/window'
import { useMe } from '@/db/people'
import { shownTitle } from '@/features/threads/thread-row'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { shouldDismissKeyboard } from '@/lib/taps'
import { instantMotion, useLast } from '@/lib/motion'
import { botState } from '@/components/status-badge'
import { RetryApply } from '@/components/bot-status'
import { useBots } from '@/db/bots'
import { Face } from '@/components/bot-face'
import { joinsOf, taggedBots } from '@/features/threads/members'
import { MOVED } from '@openhut/common/threads/thread.ts'
import { botPath, threadRoute } from '@/config/paths'
import { navigate } from '@/lib/router'
import { TurnTransport } from '@/features/threads/api/turn-stream'
import { useCreateThread, seeThread, threadPath, useThread, touchThread, useThreads, type ThreadWithMessages, threadQuery } from '@/db/threads'
import { stopThread, useRetryReply } from '@/features/threads/api/threads'
import { saidAfter } from '@/features/threads/said-after'
import { CardReply } from '@/features/threads/components/card'
import { chatSay } from '@/lib/chat-say'
import { Feedback } from '@/components/feedback'
import { plainError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { useAsks } from '@/db/asks'
import { BotFavicon } from '@/features/threads/components/bot-favicon'
import { PauseFollow } from '@/features/threads/components/work'
import { useStickToBottom } from 'use-stick-to-bottom'
import { useBotPose, useJoinThread, usePresence } from '@/db/presence'
import { doneText } from '@/features/threads/components/webhook-setup-card'
import { webhookOf } from '@/features/threads/components/webhook-message'
import { StoppedLine, ChatAsks, ChatFiles, Day, JoinedLine, Message, changesOf, workOf, uiMessageOf, type BotMessage, type AskSlots } from '@/features/threads/components/messages'
import { keepDraft, Composer, ComposerSkeleton, ClearChat } from '@/features/threads/components/composer'
import { useAttachments, fileDrop } from '@/features/threads/components/file-drop'
import { retryableReply } from '@/features/threads/retry'
import { asCoder, coderOf, deliveryOf, messageRef, queuedDelivery, senderOf, threadRows } from '@/features/threads/rows'
import { pendingStep, shouldResume, unsavedReply } from '@/features/threads/wake'
import { TrackedThreads } from '@/features/threads/components/tracked-threads'
import { LinkLine, PlanCard } from '@/features/threads/components/progress-bar'
import { Skeleton } from '@/components/ui/skeleton'
import { ThreadHead, Reopen, ContinueBar, PanelButton } from '@/features/threads/components/thread-head'
import { ChatEmpty, Welcome, StartFailure } from '@/features/threads/components/chat-empty'

export type PanelToggle = { title?: string }

export function Chat({ covered = false, bot, threadId, asks, actions, tools: after, onTitle, panel }: { covered?: boolean; bot: Bot; threadId: string; asks: AskSlots; actions?: ReactNode; tools?: ReactNode; onTitle?: () => void; panel?: PanelToggle }) {
  const tools = <>{actions}{after}</>
  const thread = useThread({ botId: bot.id, threadId })
  const shown = useLast(thread.data)
  // Hold the first paint until the thread's open asks are in too, so their cards don't push the chat up after it lands.
  const asksIn = !useAsks(bot.id).isPending
  if (!shown || shown.id !== threadId || !asksIn) return <ChatFrame covered={covered} child={threadId !== bot.id} bot={bot} tools={tools} onTitle={onTitle} panel={panel} composer={<ComposerSkeleton />}>{thread.error ? <div className="m-auto"><ErrorNote message={thread.error.message} /></div> : <ThreadSkeleton />}</ChatFrame>
  return <ThreadView covered={covered} key={shown.id} thread={shown} fetchedAt={thread.dataUpdatedAt} bot={bot} asks={asks} actions={actions} tools={after} onTitle={onTitle} panel={panel} />
}

function ThreadSkeleton() {
  return <div aria-hidden className="mx-auto mt-auto flex w-full max-w-[840px] flex-col gap-7 pb-2 phone:gap-5">
    <Skeleton className="ml-auto h-10 w-[42%] rounded-xl" />
    <div className="flex flex-col gap-2.5"><Skeleton className="h-3.5 w-[78%]" /><Skeleton className="h-3.5 w-[92%]" /><Skeleton className="h-3.5 w-[56%]" /></div>
    <Skeleton className="ml-auto h-10 w-[28%] rounded-xl" />
    <div className="flex flex-col gap-2.5"><Skeleton className="h-3.5 w-[86%]" /><Skeleton className="h-3.5 w-[64%]" /></div>
  </div>
}

function ThreadView({ covered, thread, fetchedAt, bot, asks, actions, tools, onTitle, panel }: { covered: boolean; thread: ThreadWithMessages; fetchedAt: number; bot: Bot; asks: AskSlots; actions: ReactNode; tools: ReactNode; onTitle?: () => void; panel?: PanelToggle }) {
  const coder = coderOf(thread.messages)
  const generation = useRef(0)
  const foreground = useRef(!covered)
  useLayoutEffect(() => {
    foreground.current = !covered
    return () => { foreground.current = false; generation.current++ }
  }, [covered])
  const tagged = useRef<string[]>([])
  const activeTurn = useRef(thread.activeTurn)
  activeTurn.current = thread.activeTurn
  const transport = useMemo(() => new TurnTransport<BotMessage>({
    threadId: thread.id,
    activeTurn: () => activeTurn.current,
    api: `${threadPath(thread.id)}/messages`,
    fetch: async (url, init) => {
      const started = generation.current
      const response = await openhut.fetch({ path: String(url), init })
      const moved = response.headers.get(MOVED)
      if (moved && started === generation.current && foreground.current) navigate(threadRoute({ botId: bot.id, threadId: moved }))
      return response
    },
    prepareSendMessagesRequest: ({ messages, trigger, messageId }) => {
      const people = tagged.current
      tagged.current = []
      return { body: { trigger, message: trigger === 'submit-message' ? messages.at(-1) : undefined, ...(trigger === 'regenerate-message' && messageId ? { messageId } : {}), ...(people.length ? { people } : {}) } }
    },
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
  const [stopping, setStopping] = useState<{ partial?: BotMessage }>()
  const idle = !thread.activeTurn && thread.turns.length === 0
  useEffect(() => { if (idle) setStopping(undefined) }, [idle, fetchedAt])
  const running = stored.some((message) => (message.metadata as { working?: unknown } | undefined)?.working === true)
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
    if (busy) return queue({ message: { id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, role: 'user', parts: [{ type: 'text', text }, ...files] }, people })
    tagged.current = people
    void chat.sendMessage(files.length ? { text, files } : { text })
  }
  const retry = () => void (thread.activeTurn ? chat.resumeStream() : chat.regenerate())
  const tail = chat.messages.at(-1)
  const answered = stored.at(-1)?.role === 'assistant'
  useEffect(() => { if (streaming && idle && tail?.role === 'assistant' && storedIds.has(tail.id)) void chat.stop() }, [fetchedAt, idle])
  const tailLive = (streaming || !answered || tail?.id === thread.activeTurn || tail?.id === completed.current) && tail?.role === 'assistant' ? unsavedReply(tail, storedIds) : undefined
  const live = stopping ? unsavedReply(stopping.partial, storedIds) : tailLive
  const optimistic = chat.messages.filter((message) => message.role === 'user').slice(stored.filter((message) => message.role === 'user').length)
  const bots = useBots().data
  const rows = threadRows({ stored, live, optimistic, queued: queued.map((each) => each.message), lead: thread.lead, turns: stopping ? [] : thread.turns, busy })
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
  const nameOf = (id: string) => bots?.find((each) => each.id === id)?.name
  const joins = joinsOf({ messages: shown, lead: thread.lead })
  const lead = nameOf(thread.lead)
  const phone = useMedia(PHONE)
  const many = thread.members.length > 1 && lead ? (phone ? `Message ${lead}` : `Message ${lead}, or tag a bot with @`) : undefined
  const placeholder = coder ? `Message ${CODER_LOOK[coder].name}` : many
  const joined = (ids: string[]) => ids.map((id) => { const name = nameOf(id); return name && <JoinedLine key={id} name={name} /> })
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
  useLayoutEffect(() => {
    if (thread.readOnly || covered) return
    chatSay.set(send)
    return () => chatSay.set(undefined)
  })
  const progress = threads.data?.find((each) => each.id === thread.id)?.progress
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
  const clear = bot.canEdit && chat.messages.length > 0 && <ClearChat bot={bot} threadId={thread.id} attachments={attachments} disabled={busy || attachments.uploading} />
  const feedback = <div className="mx-auto w-full max-w-[840px] px-4">
    <Feedback error={stop.error} message={`Couldn’t confirm the stop${stop.variables ? ` for ${nameOf(stop.variables) ?? 'this bot'}` : ''}. Check the latest reply and try again.`} />
    <Feedback error={retryErrors.length} message="Couldn’t retry the reply. Check the latest message and try again." />
    <Feedback error={steer.error} message="Couldn’t confirm the interruption. Check queued messages before trying again." />
  </div>
  return <ChatAsks value={asks}><ChatFiles value={files}><CardReply value={thread.readOnly ? undefined : onCardReply}><ChatFrame live={busy} covered={covered} bot={bot} thread={thread} sent={sent} tools={<>{actions}{tools}</>} onTitle={onTitle} panel={panel} onFiles={attachments.add} composer={<>{feedback}{thread.readOnly ? <ContinueBar thread={thread} /> : <Composer covered={covered} bot={bot} threadId={thread.id} busy={busy} quiet={!chat.messages.length} attachments={attachments} clear={clear} placeholder={placeholder} members={thread.members} onSend={send} onStop={stopAll} />}</>}>
    {rows.length ? <History>
      {thread.id === bot.id && <><Welcome bot={bot} /><Day iso={thread.updatedAt} /></>}
      <Rows id={thread.id} entries={rows.flatMap((row, at) => {
        if (row.kind === 'pending' && row.agentId !== bot.id && !bots?.some((each) => each.id === row.agentId)) return []
        const key = row.kind === 'message' && row.message.role === 'user' ? `user-${messageRef(row.message)}` : `row-${at}`
        return [{ at, key, size: sizeOf(row) }]
      })}>{(at) => {
        const row = rows[at]!
        if (row.kind === 'pending') {
          const watched = livePresence.agentId === row.agentId && livePresence.state !== 'idle'
          return <Fragment>{[]}<Message bot={bot} thread={thread} message={asCoder({ id: `pending-${row.agentId}`, role: 'assistant', parts: [], metadata: { agentId: row.agentId } }, coder)} seen={false} step={pendingStep({ queued: row.state === 'queued', watched, status })} live onStop={stopOne && onStopRow} />{[]}</Fragment>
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
        if (row.queued) return <Fragment>{[]}<Message bot={bot} thread={thread} message={row.message} seen={false} delivery={delivery} entering live={false} onSendNow={!thread.readOnly && ref === waiting.at(-1) ? onSendNow : undefined} />{[]}</Fragment>
        const message = row.message
        const index = positions.get(message)
        if (index === undefined) return null
        return <Fragment>{joined(joins[index]?.before ?? [])}<Message delivery={delivery} bot={bot} thread={thread} message={retries.current.has(message.id) ? { ...message, parts: [] } : row.live ? asShown(message) : message} done={setupsDone({ message, index })} seen={message === mine} entering={optimistic.includes(message)} live={(row.live && !stopping && !cutting) || retries.current.has(message.id)} step={row.live && !cutting && status ? status : retries.current.has(message.id) ? 'Thinking' : undefined} failure={message === last && streamFailure ? streamFailure : undefined} onRetry={!row.live && !retries.current.has(message.id) && retryFor(message) ? onRetryRow : undefined} onStop={stopOf({ message, going: (row.live && !cutting) || retries.current.has(message.id) })} />{joined(joins[index]?.after ?? [])}{links.filter((each) => each.at === at).map(({ link }) => <LinkLine key={link.url} link={link} />)}{at === plan && <PlanCard threadId={thread.id} />}</Fragment>
      }}</Rows>
    </History> : thread.id === bot.id && <ChatEmpty bot={bot} suggest={thread.readOnly || attachments.items.length ? undefined : send} />}
    {(last?.role === 'user' && (stopping || (!busy && stopped))) && <StoppedLine onRetry={thread.readOnly || !stopped || stopping ? undefined : () => retryMessage(stopped.id)} />}
    <asks.Pending bot={bot} threadId={thread.id} shown={new Set(shown.flatMap(changesOf))} />
    {chat.error && !busy && !streamFailure && !(last && workOf(last)?.error) && <Alert variant="destructive" className="ml-10 w-auto"><AlertDescription className="pr-24">{plainError(chat.error.message)}</AlertDescription><AlertAction><Button variant="secondary" size="sm" onClick={retry}>Try again</Button></AlertAction></Alert>}
  </ChatFrame></CardReply></ChatFiles></ChatAsks>
}

const STREAM_THROTTLE_MS = 50
const sentAt = (id: string) => id.startsWith('msg_') ? parseInt(id.slice(4, 13), 36) : Infinity


export function NewChat({ covered, bot, tools, panel }: { covered: boolean; bot: Bot; tools?: ReactNode; panel?: PanelToggle }) {
  const bots = useBots().data ?? []
  const phone = useMedia(PHONE)
  const draftKey = `new:${bot.id}`
  const generation = useRef(0)
  const create = useCreateThread(generation)
  useLayoutEffect(() => () => { generation.current++ }, [covered, bot.id])
  const attachments = useAttachments({ botId: bot.id, threadId: bot.id })
  const [sent, setSent] = useState<string>()
  const send = (text: string, people: string[], typed: string) => {
    if (covered || create.isPending) return
    const started = generation.current
    const files = attachments.items.flatMap(({ file }) => file ? [{ path: file.path, name: file.name, mediaType: file.mediaType }] : [])
    const go = () => {
      if (started !== generation.current) {
        keepDraft({ threadId: draftKey, text: typed })
        return
      }
      setSent(text)
      create.mutate({ agentIds: [...new Set([bot.id, ...taggedBots({ text, bots })])], text, ...(people.length ? { people } : {}), ...(files.length ? { files } : {}) }, { onError: () => { keepDraft({ threadId: draftKey, text: typed }); setSent(undefined) } })
    }
    if (!document.startViewTransition || instantMotion()) return go()
    document.startViewTransition(() => flushSync(go))
  }
  const composer = <div className="[view-transition-name:new-thread-composer]" inert={create.isPending}>
    <Feedback className="mx-auto max-w-[840px] px-4 pb-2" error={create.error} message="Couldn’t confirm the new thread. Check Threads before sending again." />
    <Composer covered={covered} key={sent === undefined ? 'draft' : 'pending'} bot={bot} threadId={bot.id} draftKey={draftKey} busy={create.isPending} quiet attachments={attachments} placeholder={`Start a new chat with ${bot.name}`} onSend={send} onStop={() => undefined} /></div>
  const hero = !phone && sent === undefined
  return <ChatFrame newChat covered={covered} bot={bot} tools={tools} panel={panel} onFiles={attachments.add} composer={hero ? undefined : composer}>
    {sent !== undefined && <div className="mt-auto flex flex-col items-end"><p className="m-0 max-w-[min(520px,78%)] rounded-xl rounded-br-[4px] bg-primary px-3 py-1.5 text-base/[22px] whitespace-pre-wrap text-primary-foreground [overflow-wrap:anywhere] dark:bg-[color-mix(in_oklch,var(--ink)_13%,var(--canvas))] dark:text-ink">{sent}</p></div>}
    {hero && <div className="-mx-8 my-auto phone:-mx-4 flex flex-col items-center gap-3"><Face bot={bot} size={48} /><p className="m-0 text-base text-mute [view-transition-name:new-thread-title]">New chat with {bot.name}</p><div className="w-full">{composer}</div></div>}
  </ChatFrame>
}

function ChatFrame({ newChat, live = false, covered = false, child = false, bot, thread, composer, tools, onTitle, panel, onFiles, sent, children }: { newChat?: boolean; live?: boolean; covered?: boolean; child?: boolean; bot: Bot; thread?: ThreadWithMessages; composer?: ReactNode; tools?: ReactNode; onTitle?: () => void; panel?: PanelToggle; onFiles?: (files: File[]) => void; sent?: number; children: ReactNode }) {
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const pose = useBotPose(bot)
  const { scrollRef, contentRef, isAtBottom, scrollToBottom, stopScroll } = useStickToBottom({ initial: 'instant', resize: live && !phone && !instantMotion() ? 'smooth' : 'instant' })
  const pinned = useRef(true)
  const keyboardDrag = useRef<{ x: number; y: number } | null>(null)
  const clearKeyboardDrag = () => { keyboardDrag.current = null }
  // The stick-to-bottom hook observes messages, but the pill and keyboard resize the viewport.
  const followLatest = useCallback(() => {
    if (pinned.current) void scrollToBottom({ animation: 'instant' })
  }, [scrollToBottom])
  useLayoutEffect(() => {
    if (!scrollRef.current) return
    const resize = new ResizeObserver(followLatest)
    resize.observe(scrollRef.current)
    return () => resize.disconnect()
  }, [scrollRef, followLatest])
  // Keep readers on the same visible message when the split changes the
  // wrapping width. A pinned chat remains owned by useStickToBottom.
  useLayoutEffect(() => {
    const log = scrollRef.current
    const content = contentRef.current
    if (phone || !log || !content) return
    let width = log.clientWidth
    let anchor: { node: Element; top: number } | undefined
    const remember = () => {
      if (log.clientWidth !== width) return
      anchor = undefined
      if (log.scrollHeight - log.clientHeight - log.scrollTop <= 2) return
      const top = log.getBoundingClientRect().top
      for (const node of content.children) {
        const rect = node.getBoundingClientRect()
        if (rect.bottom <= top) continue
        anchor = { node, top: rect.top - top }
        break
      }
    }
    const resize = new ResizeObserver(() => {
      if (log.clientWidth === width) return
      width = log.clientWidth
      if (anchor && content.contains(anchor.node)) {
        log.scrollTop += anchor.node.getBoundingClientRect().top - log.getBoundingClientRect().top - anchor.top
      }
      remember()
    })
    resize.observe(log)
    log.addEventListener('scroll', remember, { passive: true })
    remember()
    return () => {
      resize.disconnect()
      log.removeEventListener('scroll', remember)
    }
  }, [phone, scrollRef, contentRef])
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (isAtBottom) return setAway(false)
    const timer = setTimeout(() => setAway(true), 150)
    return () => clearTimeout(timer)
  }, [isAtBottom])
  // Rows restores the reading position on mount. Only a new send overrides it.
  useLayoutEffect(() => {
    if (sent) void scrollToBottom('instant')
  }, [sent, scrollToBottom])
  const head = thread && thread.id !== bot.id
  const pane = useContext(InPane)
  const close = pane?.close
  const retry = bot.applyError && !bot.applying && botState(bot) !== 'running' && <RetryApply bot={bot} />
  return <section data-thread-view className="flex min-w-0 flex-1 flex-col bg-canvas" {...fileDrop(onFiles)}>
    {head && !phone && <h2 tabIndex={-1} data-thread-title className="sr-only">{shownTitle(thread.title)}</h2>}
    {!covered && !pane && <><title>{`${newChat ? 'New chat · ' : ''}${bot.name} · OpenHut`}</title><BotFavicon bot={bot} dot={!!thread?.waiting} /></>}
    {phone ? <PageHeader className="still gap-1 pr-2 pl-4 [&>h2]:overflow-hidden"
      leading={<PhoneNav back={!close} label={close ? 'Close' : child || head ? 'Back' : 'All bots'} onClick={close ?? back} />}
      title={head ? <>{retry}<ThreadHead thread={thread} phone /></> : onTitle
        ? <Press className="flex h-11 min-w-0 items-center gap-2 rounded-lg px-1.5 text-ink" onClick={onTitle}><Face bot={bot} state={pose} size={28} /><span className="truncate text-base font-semibold">{bot.name}</span></Press>
        : retry || <span className="truncate">New chat</span>}
      actions={!pane && <span className="flex h-11 items-center [&>*]:size-11">{tools}</span>} />
    : <div className={cn('still relative flex shrink-0 gap-2', panel ? 'h-11 items-center px-2' : 'h-[116px] items-start px-4 pt-3')}>
      {retry}
      {head && !panel && <ThreadHead thread={thread} phone={false} />}
      {panel && head && !panel.title && <a href={botPath({ botId: bot.id })} className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border-[0.5px] border-hair bg-card px-2.5 text-caption font-medium text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)] phone:hidden"><I icon={ArrowLeft01Icon} size={15} />Main chat</a>}
      {panel && <PanelButton bot={bot} thread={thread} panel={panel} />}
      {!panel && !onTitle && (!thread || thread.id === bot.id) && <span className="absolute top-3 left-1/2 flex max-w-[50%] -translate-x-1/2 flex-col items-center gap-2 phone:hidden">
        <a href={botPath(bot.canEdit ? { botId: bot.id, dialog: 'customize' } : { botId: bot.id, dialog: 'setup', detail: 'general' })} aria-label={bot.canEdit ? `Customize ${bot.name}` : `Set up ${bot.name}`} title={bot.canEdit ? 'Customize' : undefined} className="rounded-full"><Face bot={bot} state={pose} size={56} /></a>
        <a href={botPath({ botId: bot.id, dialog: 'setup', detail: 'general' })} aria-label={`Set up ${bot.name}`} className="max-w-full truncate rounded-lg border-[0.5px] border-hair bg-card px-3.5 py-1.5 text-sm font-medium text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]">{bot.name}</a>
      </span>}
      <span className="float ml-auto flex items-center gap-0.5">{tools}
        {close && <Button size="icon" variant="ghost" aria-label="Close" title="Close thread" onClick={close} round><I icon={Cancel01Icon} size={18} /></Button>}
      </span>
    </div>}
    <div className="flex min-h-0 flex-1 flex-col">
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} data-scroll-root className={cn(away ? 'fade-tb' : 'fade-t', 'flex flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain [overflow-anchor:none] px-8 pt-5 pb-5 [scrollbar-gutter:stable_both-edges] phone:px-4 phone:pt-1 has-[~[data-bots]]:pb-[68px]')} aria-live="polite"
      onTouchStart={(event) => { keyboardDrag.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null }}
      onTouchMove={(event) => {
        const start = keyboardDrag.current
        const touch = event.touches[0]
        if (!start || !touch) return
        const dy = touch.clientY - start.y
        if (shouldDismissKeyboard({ dy }) && dy > Math.abs(touch.clientX - start.x)) { clearKeyboardDrag(); closeKeyboard() }
      }}
      onTouchEnd={clearKeyboardDrag}
      onTouchCancel={clearKeyboardDrag}
      onClick={(event) => { if (!(event.target as Element).closest('a, button, input, textarea, [role=button], [role=menuitem]')) closeKeyboard() }} onScroll={({ currentTarget }) => {
        if (phone) pinned.current = currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop <= 2
      }}>
      <div ref={contentRef} className="mx-auto flex w-full max-w-[840px] flex-1 flex-col gap-7 phone:gap-5"><PauseFollow value={stopScroll}>{children}</PauseFollow></div>
    </div>
    <div className="relative h-0 px-8 phone:px-3 has-[~[data-bots]]:-translate-y-12 has-[~[data-bots][data-expanded]]:invisible"><div className="relative mx-auto max-w-[840px]">
      <Button variant="float" size="icon" round aria-label="Scroll to the latest message" aria-hidden={!away} tabIndex={away ? 0 : -1} title="Scroll to bottom" className={cn('absolute -top-12 left-1/2 -translate-x-1/2 transition-[opacity,scale] duration-150', !away && 'pointer-events-none scale-90 opacity-0')}
        onMouseDown={event => { if (phone) event.preventDefault() }} onClick={() => void scrollToBottom(instantMotion() ? 'instant' : undefined)}><I icon={ArrowDown02Icon} size={18} /></Button>
    </div></div>
    {thread && !pane && <TrackedThreads covered={covered} key={thread.id} agentId={bot.id} parentId={thread.id} onShow={followLatest} />}
    </div>
    {thread?.id === bot.id && !pane && <StartFailure bot={bot} />}
    {thread && head && !phone && panel && <Reopen thread={thread} />}
    {!pane && <CreditAlert bot={bot} />}
    {composer}
    </div>
  </section>
}

const InPane = createContext<{ close?: () => void } | undefined>(undefined)

export function ThreadPane({ covered, bot, threadId, asks, sheet, still, tabs, enlarged, onEnlarge, onClose }: { covered: boolean; bot: Bot; threadId: string; asks: AskSlots; sheet?: boolean; still?: boolean; tabs?: ReactNode; enlarged?: boolean; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  const chat = <InPane value={sheet ? { close: onClose } : {}}><Chat covered={covered} bot={bot} threadId={threadId} asks={asks} /></InPane>
  if (sheet) return chat
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-canvas">
    <PaneHead tabs={tabs} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose} />
    <div className={cn('flex min-h-0 flex-1', still && 'pointer-events-none')}>{chat}</div>
  </div>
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

function closeKeyboard() {
  if (document.documentElement.hasAttribute('data-keyboard') && document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

type Seen = { sizes: VirtualItem[]; key?: VirtualItem['key']; delta?: number; top?: number }
const seen = new Map<string, Seen>()
const MAX_RECENT_THREADS = 24

const sizeOf = (row: { kind: string; message?: { parts: readonly object[] } }) => row.message ? Math.min(1400, 56 + row.message.parts.reduce<number>((sum, part) => sum + ('text' in part && typeof part.text === 'string' ? part.text.length / 4 : 120), 0)) : 64

// Mount controls and composer first. React can yield while preparing the history
// without mounting a second composer or forcing a wait for the next frame.
function History({ children }: { children: ReactNode }) {
  const ready = useDeferredValue(true, false)
  return ready ? children : <ThreadSkeleton />
}

type Entry = { at: number; key: string; size: number }
type RenderRow = (at: number) => ReactNode

// A scroll changes the visible range. Only build message elements for rows entering it.
const RowContent = memo(function RowContent({ at, render }: { at: number; render: RenderRow }) {
  return render(at)
})

function Rows({ id, entries, children }: { id: string; entries: Entry[]; children: RenderRow }) {
  const phone = useMedia(PHONE)
  const pause = useContext(PauseFollow)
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
    gap: phone ? 20 : 28,
    overscan: phone ? 2 : 4,
    scrollMargin: margin,
    initialMeasurementsCache: was?.sizes,
    initialRect: { width: 0, height: innerHeight },
    initialOffset: was?.top ?? Number.MAX_SAFE_INTEGER,
  })
  useLayoutEffect(() => {
    const log = box.current?.closest<HTMLElement>('[aria-live]')
    if (!log || !box.current) return
    setMargin(box.current.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop)
    setScroller(log)
  }, [])
  useLayoutEffect(() => {
    if (!scroller) return
    const at = was?.key === undefined ? -1 : entries.findIndex(({ key }) => key === was.key)
    const start = at < 0 ? undefined : rows.getOffsetForIndex(at, 'start')?.[0]
    if (start === undefined) scroller.scrollTop = scroller.scrollHeight
    else {
      pause?.()
      scroller.scrollTop = start + (was?.delta ?? 0)
    }
    // Save only measured rows, once on exit. Keeping the full virtualizer cache
    // retained every estimate and did layout reads on every scroll frame.
    return () => {
      const top = scroller.scrollTop
      const first = rows.getVirtualItems().find((item) => item.end > top)
      const away = scroller.scrollHeight - top - scroller.clientHeight > 80
      seen.delete(id)
      seen.set(id, { sizes: rows.takeSnapshot(), ...away && first ? { key: first.key, delta: top - first.start, top } : {} })
      if (seen.size > MAX_RECENT_THREADS) seen.delete(seen.keys().next().value!)
    }
  }, [scroller])
  const items = rows.getVirtualItems()
  const total = rows.getTotalSize()
  return <div ref={box} className="flex shrink-0 flex-col gap-7 phone:gap-5" style={{ paddingTop: (items[0]?.start ?? margin) - margin, paddingBottom: total - ((items.at(-1)?.end ?? margin) - margin) }}>
    {items.map((item) => <div key={item.key} data-index={item.index} ref={rows.measureElement} className="flex flex-col gap-7 phone:gap-5"><RowContent at={entries[item.index]!.at} render={children} /></div>)}
  </div>
}
