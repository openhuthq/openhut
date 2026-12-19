import { CreditAlert } from '@/components/credit-alert'
import { PageHeader } from '@/components/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import * as z from 'zod/mini'
import { useChat } from '@ai-sdk/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { startFailedKey, threadKey } from '@/lib/query-keys'
import { ArrowDown02Icon, ArrowLeft01Icon, Cancel01Icon, Clock01Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { openhut } from '@/lib/openhut'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { CODER_LOOK, type Agent } from '@openhut/common/agents/agent.ts'
import { CoderMark } from '@/components/coder-mark'
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip } from '@/components/ui/tooltip'
import { ErrorNote } from '@/components/error-note'
import { I, ICON_BUTTON, PaneHead } from '@/components/kit'
import { useProviders } from '@/lib/queries/models'
import { useIsAdmin, useMe, useOwner, usePeople } from '@/lib/queries/people'
import { personName } from '@/lib/format'
import { membersOf, RenameField, ThreadFaces } from '@/features/threads/components/thread-list'
import { shownTitle } from '@/features/threads/sidebar'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { reducedMotion, useLast } from '@/lib/motion'
import { agentState } from '@/components/status-badge'
import { RetryApply } from '@/components/agent-status'
import { useAgents, useUpdateAgent } from '@/lib/queries/agents'
import { Face } from '@/components/agent-face'
import { joinsOf, taggedAgents } from '@/features/threads/members'
import { MOVED } from '@openhut/common/threads/thread.ts'
import { agentPath, threadRoute } from '@/config/paths'
import { navigate } from '@/lib/router'
import { TurnTransport } from '@/features/threads/api/turn-stream'
import { useCreateThread, useSeeThread, stopThread, threadQuery, useRetryReply, threadPath, useRenameThread, useThread, useSettle, useTouchThread, useThreads, useDelegations, type ThreadWithMessages } from '@/features/threads/api/threads'
import { PLATFORM_WORD, placeName, sourceOf, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { saidAfter } from '@/lib/said-after'
import { CardReply } from '@/features/threads/components/card'
import { chatSay } from '@/lib/chat-say'
import { Feedback } from '@/components/feedback'
import { plainError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { useAsks } from '@/lib/queries/asks'
import { AgentFavicon } from '@/components/agent-favicon'
import { PauseFollow } from '@/features/threads/components/work'
import { useStickToBottom } from 'use-stick-to-bottom'
import { namesLine, useAgentPose, useJoinThread, usePresence } from '@/lib/thread-live'
import { webhookOf } from '@/features/threads/components/webhook-message'
import { StoppedLine, ChatAsks, ChatFiles, Day, JoinedLine, Message, AgentReply, changesOf, workOf, uiMessageOf, type AgentMessage, type AskSlots } from '@/features/threads/components/messages'
import { keepDraft, Composer, ComposerSkeleton, ClearChat } from '@/features/threads/components/composer'
import { useAttachments, fileDrop } from '@/features/threads/components/file-drop'
import { retryableReply } from '@/features/threads/retry'
import { asCoder, coderOf, deliveryOf, leadAsked, messageRef, queuedDelivery, senderOf, threadRows, workingRuns } from '@/features/threads/rows'
import { pendingStep, shouldResume } from '@/features/threads/wake'
import { TrackedThreads } from '@/features/threads/components/tracked-threads'
import { LinkLine, PlanCard } from '@/features/threads/components/progress-bar'

export type PanelToggle = { title?: string; open: boolean; onToggle: () => void }

export function Chat({ agent, threadId, asks, actions, tools: after, onTitle, panel }: { agent: Agent; threadId: string; asks: AskSlots; actions?: ReactNode; tools?: ReactNode; onTitle?: () => void; panel?: PanelToggle }) {
  const tools = <>{actions}{after}</>
  const thread = useThread({ agentId: agent.id, threadId })
  const shown = useLast(thread.data)
  // Hold the first paint until the thread's open asks are in too, so their cards don't push the chat up after it lands.
  const asksIn = !useAsks(agent.id).isPending
  if (!shown || !asksIn) return <ChatFrame agent={agent} tools={tools} onTitle={onTitle} panel={panel} composer={<ComposerSkeleton />}>{thread.error ? <div className="m-auto"><ErrorNote message={thread.error.message} /></div> : <ThreadSkeleton />}</ChatFrame>
  return <ThreadView key={shown.id} thread={shown} fetchedAt={thread.dataUpdatedAt} agent={agent} asks={asks} actions={actions} tools={after} onTitle={onTitle} panel={panel} />
}

const LINE = 'block h-3.5 animate-pulse rounded-md bg-soft'

function ThreadSkeleton() {
  return <div aria-hidden className="mx-auto flex w-full max-w-[840px] animate-[fadein_.2s_ease-out_.3s_both] flex-col gap-7 pt-1">
    <i className="ml-auto block h-10 w-[42%] animate-pulse rounded-xl bg-soft" />
    <div className="flex flex-col gap-2.5"><i className={cn(LINE, 'w-[78%]')} /><i className={cn(LINE, 'w-[92%]')} /><i className={cn(LINE, 'w-[56%]')} /></div>
    <i className="ml-auto block h-10 w-[28%] animate-pulse rounded-xl bg-soft" />
    <div className="flex flex-col gap-2.5"><i className={cn(LINE, 'w-[86%]')} /><i className={cn(LINE, 'w-[64%]')} /></div>
  </div>
}

function ThreadView({ thread, fetchedAt, agent, asks, actions, tools, onTitle, panel }: { thread: ThreadWithMessages; fetchedAt: number; agent: Agent; asks: AskSlots; actions: ReactNode; tools: ReactNode; onTitle?: () => void; panel?: PanelToggle }) {
  const touch = useTouchThread()
  const tagged = useRef<string[]>([])
  const activeTurn = useRef(thread.activeTurn)
  activeTurn.current = thread.activeTurn
  const transport = useMemo(() => new TurnTransport<AgentMessage>({
    threadId: thread.id,
    activeTurn: () => activeTurn.current,
    api: `${threadPath(thread.id)}/messages`,
    fetch: async (url, init) => {
      const response = await openhut.fetch({ path: String(url), init })
      const moved = response.headers.get(MOVED)
      if (moved) navigate(threadRoute({ agentId: agent.id, threadId: moved }))
      return response
    },
    prepareSendMessagesRequest: ({ messages, trigger, messageId }) => {
      const people = tagged.current
      tagged.current = []
      return { body: { trigger, message: trigger === 'submit-message' ? messages.at(-1) : undefined, ...(trigger === 'regenerate-message' && messageId ? { messageId } : {}), ...(people.length ? { people } : {}) } }
    },
  }), [thread.id, agent.id])
  const [status, setStatus] = useState('')
  const stored = useMemo(() => thread.messages.map(uiMessageOf), [thread.messages])
  const storedIds = useMemo(() => new Set(stored.map((message) => message.id)), [stored])
  const lastReply = [...stored].reverse().find((message) => message.role === 'assistant')
  const stopped = stored.at(-1)?.role === 'user' && (lastReply?.metadata as { stopped?: unknown } | undefined)?.stopped === true ? lastReply : undefined
  const completed = useRef<string | null>(null)
  const resuming = useRef<string | null>(null)
  const chat = useChat<AgentMessage>({
    id: thread.id, messages: stored, transport, throttle: STREAM_THROTTLE_MS,
    onData: (part) => { if (part.type === 'data-status') setStatus(part.data.text) },
    onFinish: ({ message, isAbort, isError, isDisconnect }) => {
      if (!isAbort && !isError && !isDisconnect) completed.current = message.id
      setStatus('')
      touch(thread)
    },
  })
  const attachments = useAttachments({ agentId: agent.id, threadId: thread.id })
  const files = useMemo(() => ({ agentId: agent.id, threadId: thread.id, asleep: agent.asleep }), [agent.id, thread.id, agent.asleep])
  const streaming = chat.status === 'submitted' || chat.status === 'streaming'
  const ready = !streaming
  const retryReply = useRetryReply({ agentId: agent.id, threadId: thread.id })
  const [retrying, setRetrying] = useState(0)
  const retries = useRef(new Map<string, { agentId: string; sent: Promise<unknown> }>())
  const client = useQueryClient()
  const [stopping, setStopping] = useState(false)
  const idle = !thread.activeTurn && thread.turns.length === 0
  useEffect(() => { if (idle) setStopping(false) }, [idle, fetchedAt])
  const running = stored.some((message) => (message.metadata as { working?: unknown } | undefined)?.working === true)
  const busy = !stopping && (streaming || !idle || running || retrying > 0 || retryReply.isPending)
  const refresh = () => client.invalidateQueries({ queryKey: threadKey(thread.id) })
  const stop = useMutation({
    mutationFn: (only?: string) => stopThread({ agentId: agent.id, threadId: thread.id, only }),
    onError: () => setStopping(false),
    onSettled: refresh,
  })
  const stopAll = () => {
    setStopping(true)
    void chat.stop()
    stop.mutate(undefined)
  }
  const [retryErrors, setRetryErrors] = useState<string[]>([])
  const retryMessage = (id: string) => {
    setRetryErrors((all) => all.filter((each) => each !== id))
    return retryReply.mutateAsync(id).catch(() => setRetryErrors((all) => [...all, id]))
  }
  const retryFor = (message: AgentMessage) => {
    const empty = message.role === 'assistant' && !message.parts.some((part) => part.type !== 'step-start')
    const at = thread.messages.findIndex((each) => each.id === message.id)
    const latest = at > thread.messages.map((each) => each.role).lastIndexOf('user')
    if (thread.readOnly || message.role !== 'assistant' || !latest || !(retryableReply(message) || empty || message.id === thread.messages.at(-1)?.id)) return undefined
    return () => {
      const agentId = typeof (message.metadata as { agentId?: unknown } | undefined)?.agentId === 'string' ? String((message.metadata as { agentId: string }).agentId) : thread.lead
      flushSync(() => setRetrying((count) => count + 1))
      const sent = retryMessage(message.id).finally(() => { retries.current.delete(message.id); setRetrying((count) => count - 1) })
      retries.current.set(message.id, { agentId, sent })
      return sent
    }
  }
  useJoinThread(thread.id)
  const user = useMe().data?.user
  const me = user?.email ?? ''
  useEffect(() => {
    if (ready && (!thread.activeTurn || completed.current !== thread.activeTurn)) chat.setMessages(stored)
  }, [stored, thread.activeTurn])
  useEffect(() => {
    const id = thread.activeTurn
    if (!ready || !id || stopping || !shouldResume({ turn: id, completed: completed.current, resuming: resuming.current, stored: storedIds })) return
    resuming.current = id
    void chat.resumeStream().finally(() => { if (resuming.current === id) resuming.current = null })
  }, [thread.activeTurn, fetchedAt, ready, stopping])
  useSeen({ agentId: agent.id, threadId: thread.id, count: thread.messages.length })
  type Queued = { message: AgentMessage; people: string[]; sent: AbortController; problem?: 'failed' | 'unknown' | 'checking' }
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
    const latest = await client.fetchQuery({ ...threadQuery({ agentId: agent.id, threadId: thread.id }), staleTime: 0 }).catch(() => undefined)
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
    if (stop.isError) stop.reset()
    if (steer.isError) steer.reset()
    setRetryErrors([])
    touch(thread)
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
  const tailLive = (streaming || !answered || tail?.id === thread.activeTurn || tail?.id === completed.current) && tail?.role === 'assistant' && !storedIds.has(tail.id) ? tail : undefined
  const spoke = !!tailLive?.parts.some((part) => part.type === 'text' && part.text.trim())
  const live = stopping && !spoke ? undefined : tailLive
  const optimistic = chat.messages.filter((message) => message.role === 'user').slice(stored.filter((message) => message.role === 'user').length)
  const agents = useAgents().data
  const rows = threadRows({ stored, live, optimistic, queued: queued.map((each) => each.message), lead: thread.lead, turns: stopping ? [] : thread.turns, busy })
  const problems = new Map(queued.filter((item) => item.problem).map((item) => [item.message.id, item]))
  const waiting = rows.flatMap((row) => row.kind === 'message' && row.queued && !problems.has(messageRef(row.message)) && deliveryOf(row.message, true, sentNow.has(messageRef(row.message))) === 'queued' ? [messageRef(row.message)] : [])
  const cutting = rows.some((row) => row.kind === 'message' && row.queued && !problems.has(messageRef(row.message)) && deliveryOf(row.message, true, sentNow.has(messageRef(row.message))) === 'steering')
  const steer = useMutation({
    mutationFn: (_keys: string[]) => stopThread({ agentId: agent.id, threadId: thread.id, keep: true }),
    onError: (_error, keys) => setSentNow((done) => new Set([...done].filter((key) => !keys.includes(key)))),
    onSettled: refresh,
  })
  const sendNow = () => {
    const keys = waiting
    setSentNow((done) => new Set([...done, ...keys]))
    steer.mutate(keys)
  }
  const shown = rows.flatMap((row) => row.kind === 'message' && !row.queued ? [row.message] : [])
  const last = shown.at(-1)
  const streamFailure = chat.error && !busy && last?.role === 'assistant' ? plainError(chat.error.message) : undefined
  const mine = [...shown].reverse().find((message) => message.role === 'user' && !webhookOf(message.metadata) && (senderOf({ message, people: user ? [user] : [] }) ?? me) === me)
  const said = saidAfter(shown)
  const livePresence = usePresence(thread.id).agent
  const threads = useThreads()
  const nameOf = (id: string) => agents?.find((each) => each.id === id)?.name
  const joins = joinsOf({ messages: shown, lead: thread.lead })
  const lead = nameOf(thread.lead)
  const phone = useMedia(PHONE)
  const coder = coderOf(thread.messages)
  const runs = workingRuns(useDelegations({ parentId: thread.id, enabled: true }).data)
  const many = thread.members.length > 1 && lead ? (phone ? `Message ${lead}` : `Message ${lead}, or tag an agent with @`) : undefined
  const placeholder = coder ? `Message ${CODER_LOOK[coder].name}` : many
  const joined = (ids: string[]) => ids.map((id) => { const name = nameOf(id); return name && <JoinedLine key={id} name={name} /> })
  const stopOne = thread.members.length > 1 ? (only: string) => {
    const pending = [...retries.current.values()].filter((each) => each.agentId === only).map((each) => each.sent)
    return Promise.all(pending).then(() => stop.mutate(only))
  } : undefined
  const stopOf = ({ message, going }: { message: AgentMessage; going: boolean }) => {
    if ((message.metadata as { working?: unknown } | undefined)?.working === true) return undefined
    return going && busy ? stopOne : undefined
  }
  useEffect(() => {
    if (thread.readOnly) return
    chatSay.set(send)
    return () => chatSay.set(undefined)
  })
  const [extra, setExtra] = useState(0)
  const from = Math.max(0, rows.length - WINDOW - extra)
  const progress = threads.data?.find((each) => each.id === thread.id)?.progress
  const placeOf = (iso?: string) => rows.slice(from).reduce((last, row, at) => row.kind !== 'pending' && !row.queued && sentAt(row.message.id) <= (Date.parse(iso ?? '') || Infinity) ? at : last, -1)
  const plan = placeOf(progress?.at)
  const links = progress?.links.map((link) => ({ link, at: placeOf(link.at) })) ?? []
  const clear = agent.canEdit && chat.messages.length > 0 && <ClearChat agent={agent} threadId={thread.id} attachments={attachments} disabled={busy || attachments.uploading} />
  const feedback = <div className="mx-auto w-full max-w-[768px] px-4">
    <Feedback error={stop.error} message={`Couldn’t confirm the stop${stop.variables ? ` for ${nameOf(stop.variables) ?? 'this agent'}` : ''}. Check the latest reply and try again.`} />
    <Feedback error={retryErrors.length} message="Couldn’t retry the reply. Check the latest message and try again." />
    <Feedback error={steer.error} message="Couldn’t confirm the interruption. Check queued messages before trying again." />
  </div>
  return <ChatAsks value={asks}><ChatFiles value={files}><CardReply value={thread.readOnly ? undefined : (text) => { send(text); return true }}><ChatFrame agent={agent} thread={thread} sent={sent} tools={<>{actions}{tools}</>} onTitle={onTitle} panel={panel} onFiles={attachments.add} composer={<>{feedback}{thread.readOnly ? <ContinueBar thread={thread} /> : <Composer agent={agent} threadId={thread.id} busy={busy} quiet={!chat.messages.length} attachments={attachments} clear={clear} placeholder={placeholder} members={thread.members} onSend={send} onStop={stopAll} />}</>}>
    {rows.length ? <>
      {from > 0 ? <Earlier key={from} onShow={() => setExtra((count) => count + WINDOW)} /> : thread.id === agent.id && <><Welcome agent={agent} /><Day iso={thread.updatedAt} /></>}
      {rows.slice(from).map((row, at) => {
        const key = `row-${from + at}`
        if (row.kind === 'pending') {
          const other = agents?.find((each) => each.id === row.agentId) ?? (row.agentId === agent.id ? agent : undefined)
          if (!other) return null
          const watched = livePresence.agentId === row.agentId && livePresence.state !== 'idle'
          return <Fragment key={key}>{[]}<Message agent={agent} thread={thread} message={asCoder({ id: `pending-${row.agentId}`, role: 'assistant', parts: [], metadata: { agentId: row.agentId } }, coder)} said={() => false} seen={false} step={pendingStep({ queued: row.state === 'queued', watched, status })} live onStop={stopOne} />{[]}</Fragment>
        }
        const ref = messageRef(row.message)
        const identity = row.message.role === 'user' ? `user-${ref}` : key
        const delivery = deliveryOf(row.message, !!row.queued, sentNow.has(ref))
        const problem = row.queued && problems.get(ref)
        if (problem) return <div key={identity} className="flex flex-col gap-1">
          <Message agent={agent} thread={thread} message={row.message} said={() => false} seen={false} entering={false} live={false} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {problem.problem === 'checking' && <Feedback message="Checking delivery…" />}
            <Feedback error={problem.problem === 'unknown'} message="Couldn’t check delivery. Check again before resending." />
            <Feedback error={problem.problem === 'failed'} message="Not sent. Try again." />
            {problem.problem === 'unknown' && <Button type="button" size="sm" variant="secondary" onClick={() => void check(problem)}>Check again</Button>}
            {problem.problem === 'failed' && !thread.readOnly && <Button type="button" size="sm" variant="secondary" onClick={() => post(problem)}>Resend</Button>}
            <Button type="button" size="sm" variant="ghost" onClick={() => setQueued((list) => list.filter((item) => item !== problem))}>Dismiss</Button>
          </div>
        </div>
        if (row.queued) return <Fragment key={identity}>{[]}<Message agent={agent} thread={thread} message={row.message} said={() => false} seen={false} delivery={delivery} entering live={false} onSendNow={!thread.readOnly && ref === waiting.at(-1) ? sendNow : undefined} />{[]}</Fragment>
        const message = row.message
        const index = shown.indexOf(message)
        if (index < 0) return null
        return <Fragment key={identity}>{joined(joins[index]?.before ?? [])}<Message delivery={delivery} agent={agent} thread={thread} message={retries.current.has(message.id) ? { ...message, parts: [] } : row.live ? asCoder(message, coder) : message} said={(text) => said(index, text)} seen={message === mine} entering={optimistic.includes(message)} live={(row.live && !stopping && !cutting) || retries.current.has(message.id)} step={row.live && !cutting && status ? status : retries.current.has(message.id) ? 'Thinking' : undefined} failure={message === last && streamFailure ? streamFailure : undefined} onRetry={row.live || retries.current.has(message.id) ? undefined : retryFor(message)} onStop={stopOf({ message, going: (row.live && !cutting) || retries.current.has(message.id) })} />{joined(joins[index]?.after ?? [])}{links.filter((each) => each.at === at).map(({ link }) => <LinkLine key={link.url} link={link} />)}{at === plan && <PlanCard threadId={thread.id} />}</Fragment>
      })}
    </> : thread.id === agent.id && <ChatEmpty agent={agent} suggest={thread.readOnly || attachments.items.length ? undefined : send} />}
    {runs.map((run) => <AgentReply key={run.id} agent={agent} threadId={run.id} message={{ id: `run-${run.id}`, role: 'assistant', parts: [], metadata: { coder: run.coder, working: true } }} live={false} />)}
    {((stopping && !spoke) || (!busy && stopped)) && <StoppedLine onRetry={thread.readOnly || !stopped || stopping ? undefined : () => retryMessage(stopped.id)} />}
    <asks.Pending agent={agent} threadId={thread.id} shown={new Set(shown.flatMap(changesOf))} />
    {chat.error && !busy && !streamFailure && !(last && workOf(last)?.error) && <Alert variant="destructive" className="ml-10 w-auto"><AlertDescription className="pr-24">{plainError(chat.error.message)}</AlertDescription><AlertAction><Button type="button" variant="secondary" size="sm" onClick={retry}>Try again</Button></AlertAction></Alert>}
  </ChatFrame></CardReply></ChatFiles></ChatAsks>
}

const STREAM_THROTTLE_MS = 50
const WINDOW = 60
const sentAt = (id: string) => id.startsWith('msg_') ? parseInt(id.slice(4, 13), 36) : Infinity

function Earlier({ onShow }: { onShow: () => void }) {
  const mark = useRef<HTMLDivElement>(null)
  const show = useRef(onShow)
  show.current = onShow
  useEffect(() => {
    const element = mark.current
    const log = element?.closest('[aria-live]')
    if (!element || !log) return
    let below = 0
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      below = log.scrollHeight - log.scrollTop
      flushSync(() => show.current())
      log.scrollTop = log.scrollHeight - below
    }, { root: log, rootMargin: '600px 0px 0px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return <div ref={mark} aria-hidden className="h-px shrink-0" />
}

export function NewChat({ agent, tools, panel }: { agent: Agent; tools?: ReactNode; panel?: PanelToggle }) {
  const agents = useAgents().data ?? []
  const create = useCreateThread()
  const phone = useMedia(PHONE)
  const draftKey = `new:${agent.id}`
  const attachments = useAttachments({ agentId: agent.id, threadId: agent.id })
  const [sent, setSent] = useState<string>()
  const send = (text: string, people: string[], typed: string) => {
    if (create.isPending) return
    const files = attachments.items.flatMap(({ file }) => file ? [{ path: file.path, name: file.name, mediaType: file.mediaType }] : [])
    const go = () => {
      setSent(text)
      create.mutate({ agentIds: [...new Set([agent.id, ...taggedAgents({ text, agents })])], text, ...(people.length ? { people } : {}), ...(files.length ? { files } : {}) }, { onError: () => { keepDraft({ threadId: draftKey, text: typed }); setSent(undefined) } })
    }
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return go()
    document.startViewTransition(() => flushSync(go))
  }
  const composer = <div className="[view-transition-name:new-thread-composer]" inert={create.isPending}>
    <Feedback className="mx-auto max-w-[768px] px-4 pb-2" error={create.error} message="Couldn’t confirm the new thread. Check Threads before sending again." />
    <Composer key={sent === undefined ? 'draft' : 'pending'} agent={agent} threadId={agent.id} draftKey={draftKey} busy={create.isPending} quiet attachments={attachments} placeholder={`Start a new chat with ${agent.name}`} onSend={send} onStop={() => undefined} /></div>
  const hero = !phone && sent === undefined
  return <ChatFrame agent={agent} tools={tools} panel={panel} onFiles={attachments.add} composer={hero ? undefined : composer}>
    <title>{`New chat · ${agent.name} · OpenHut`}</title>
    {sent !== undefined && <div className="mt-auto flex flex-col items-end"><p className="m-0 max-w-[min(520px,78%)] rounded-xl rounded-br-[4px] bg-primary px-3 py-1.5 text-base/[22px] whitespace-pre-wrap text-primary-foreground [overflow-wrap:anywhere] dark:bg-[color-mix(in_oklch,var(--ink)_13%,var(--canvas))] dark:text-ink">{sent}</p></div>}
    {hero && <div className="-mx-8 my-auto phone:-mx-4 flex flex-col items-center gap-3"><Face agent={agent} size={48} /><p className="m-0 text-base text-mute [view-transition-name:new-thread-title]">New chat with {agent.name}</p><div className="w-full">{composer}</div></div>}
  </ChatFrame>
}

function ChatFrame({ agent, thread, composer, tools, onTitle, panel, onFiles, sent, children }: { agent: Agent; thread?: ThreadWithMessages; composer?: ReactNode; tools?: ReactNode; onTitle?: () => void; panel?: PanelToggle; onFiles?: (files: File[]) => void; sent?: number; children: ReactNode }) {
  const phone = useMedia(PHONE)
  const back = usePhoneBack()
  const pose = useAgentPose(agent)
  const { scrollRef, contentRef, isAtBottom, scrollToBottom, stopScroll } = useStickToBottom({ initial: 'instant', resize: 'smooth' })
  const pinned = useRef(true)
  // The stick-to-bottom hook observes messages, but the pill and keyboard resize the viewport.
  const followLatest = useCallback(() => {
    if (pinned.current) void scrollToBottom({ animation: 'instant' })
  }, [scrollToBottom])
  useLayoutEffect(() => {
    if (!phone || !scrollRef.current) return
    const resize = new ResizeObserver(followLatest)
    resize.observe(scrollRef.current)
    return () => resize.disconnect()
  }, [phone, scrollRef, followLatest])
  const [away, setAway] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    if (isAtBottom) return setAway(false)
    const timer = setTimeout(() => setAway(true), 150)
    return () => clearTimeout(timer)
  }, [isAtBottom])
  useLayoutEffect(() => { void scrollToBottom({ animation: 'instant', ignoreEscapes: true, duration: 500 }) }, [thread?.id, sent])
  const head = thread && thread.id !== agent.id
  const pane = useContext(InPane)
  const close = pane?.close
  const retry = agent.applyError && !agent.applying && agentState(agent) !== 'running' && <RetryApply agent={agent} />
  return <section data-thread-view className="flex min-w-0 flex-1 flex-col bg-canvas" {...fileDrop(onFiles)}>
    {head && !phone && <h2 tabIndex={-1} data-thread-title className="sr-only">{shownTitle(thread.title)}</h2>}
    {!pane && <><title>{`${agent.name} · OpenHut`}</title><AgentFavicon agent={agent} dot={!!thread?.waiting} /></>}
    {phone ? <PageHeader className="still gap-1 px-2 [&>h2]:overflow-hidden"
      leading={<PhoneNav className="rounded-lg bg-transparent shadow-none!" back={!close} label={close ? 'Close' : head ? 'Back' : 'All agents'} onClick={close ?? back} />}
      title={head ? <>{retry}<ThreadHead thread={thread} phone /></> : onTitle
        ? <Button type="button" variant="bare" className="flex h-11 min-w-0 items-center gap-2 rounded-lg px-1.5 text-ink" onClick={onTitle}><Face agent={agent} state={pose} size={28} /><span className="truncate text-base font-semibold">{agent.name}</span></Button>
        : retry || <span className="truncate">New chat</span>}
      actions={!pane && <span className="flex h-11 items-center [&>*]:size-11">{tools}</span>} />
    : <div className={cn('still relative flex shrink-0 gap-2', panel ? 'h-11 items-center px-2' : 'h-[116px] items-start px-4 pt-3')}>
      {retry}
      {head && !panel && <ThreadHead thread={thread} phone={false} />}
      {panel && head && !panel.title && <a href={agentPath({ agentId: agent.id })} className="flex h-7 shrink-0 items-center gap-1 rounded-md border-[0.5px] border-hair bg-card pr-3 pl-1.5 text-[13px] font-medium text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)] phone:hidden"><I icon={ArrowLeft01Icon} size={15} />Main chat</a>}
      {panel && <PanelButton agent={agent} thread={thread} panel={panel} />}
      {!panel && !onTitle && (!thread || thread.id === agent.id) && <span className="absolute top-3 left-1/2 flex max-w-[50%] -translate-x-1/2 flex-col items-center gap-2 phone:hidden">
        <a href={agentPath(agent.canEdit ? { agentId: agent.id, dialog: 'customize' } : { agentId: agent.id, dialog: 'setup', detail: 'general' })} aria-label={agent.canEdit ? `Customize ${agent.name}` : `Set up ${agent.name}`} title={agent.canEdit ? 'Customize' : undefined} className="rounded-full"><Face agent={agent} state={pose} size={56} /></a>
        <a href={agentPath({ agentId: agent.id, dialog: 'setup', detail: 'general' })} aria-label={`Set up ${agent.name}`} className="max-w-full truncate rounded-lg border-[0.5px] border-hair bg-card px-3.5 py-1.5 text-sm font-medium text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]">{agent.name}</a>
      </span>}
      <span className="float ml-auto flex items-center gap-0.5">{tools}
        {close && <Button type="button" variant="bare" aria-label="Close" title="Close thread" onClick={close} className={cn(ICON_BUTTON, 'size-8 rounded-full')}><I icon={Cancel01Icon} size={18} /></Button>}
      </span>
    </div>}
    <div className="flex min-h-0 flex-1 flex-col transition-[padding] duration-300 ease-out min-[1180px]:in-data-threads:pr-[352px]">
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className={cn(away ? 'fade-tb' : 'fade-t', 'flex flex-1 flex-col overflow-x-hidden overflow-y-auto px-8 pt-5 pb-3 transition-[padding] [scrollbar-gutter:stable_both-edges] phone:px-4 phone:pt-1 has-[~[data-agents]]:pb-16')} aria-live="polite" onTouchMove={closeKeyboard} onClick={(event) => { if (!(event.target as Element).closest('a, button, input, textarea, [role=button], [role=menuitem]')) closeKeyboard() }} onScroll={({ currentTarget }) => {
        if (phone) pinned.current = currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop <= 2
        setScrolled(currentTarget.scrollTop > 8)
      }}>
      <div ref={contentRef} className="mx-auto flex w-full max-w-[768px] flex-1 flex-col gap-7 phone:gap-5"><PauseFollow value={stopScroll}>{children}</PauseFollow></div>
    </div>
    <div className="relative h-0 px-8 phone:px-3 has-[~[data-agents]]:-translate-y-12 has-[~[data-agents][data-expanded]]:invisible"><div className="relative mx-auto max-w-[768px]">
      <Button type="button" variant="bare" aria-label="Scroll to the latest message" aria-hidden={!away} tabIndex={away ? 0 : -1} title="Scroll to bottom" className={cn('absolute -top-12 left-1/2 grid size-9 -translate-x-1/2 place-items-center rounded-full border border-hair bg-card text-ink shadow-pop phone:after:absolute phone:after:size-11 transition-[opacity,scale] duration-150 hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_6%)]', !away && 'pointer-events-none scale-90 opacity-0')}
        onMouseDown={event => { if (phone) event.preventDefault() }} onClick={() => void scrollToBottom(phone && reducedMotion() ? 'instant' : undefined)}><I icon={ArrowDown02Icon} size={18} /></Button>
    </div></div>
    {thread && !pane && <TrackedThreads key={thread.id} agentId={agent.id} parentId={thread.id} onShow={followLatest} />}
    </div>
    {thread?.id === agent.id && !pane && <StartFailure agent={agent} />}
    {thread && head && !phone && panel && <Reopen thread={thread} />}
    {!pane && <CreditAlert agent={agent} />}
    {composer}
    </div>
  </section>
}

const InPane = createContext<{ close?: () => void } | undefined>(undefined)


export function ThreadPane({ agent, threadId, asks, sheet, still, tabs, enlarged, onEnlarge, onClose }: { agent: Agent; threadId: string; asks: AskSlots; sheet?: boolean; still?: boolean; tabs?: ReactNode; enlarged?: boolean; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }) {
  const chat = <InPane value={sheet ? { close: onClose } : {}}><Chat agent={agent} threadId={threadId} asks={asks} /></InPane>
  if (sheet) return chat
  return <div className="flex min-h-0 w-full flex-1 flex-col bg-canvas">
    <PaneHead tabs={tabs} enlarged={enlarged} onEnlarge={onEnlarge} onClose={onClose} />
    <div className={cn('flex min-h-0 flex-1', still && 'pointer-events-none')}>{chat}</div>
  </div>
}

function StartFailure({ agent }: { agent: Agent }) {
  const client = useQueryClient()
  const key = startFailedKey(agent.id)
  const failed = useQuery({ queryKey: key, queryFn: () => false, enabled: false })
  const start = useUpdateAgent(agent.id)
  useEffect(() => {
    if (failed.data && agent.status === 'running') client.setQueryData(startFailedKey(agent.id), false)
  }, [failed.data, agent.status, agent.id, client])
  if (!failed.data || agent.status === 'running' || agent.applyError) return null
  return <div className="mx-auto flex max-w-[768px] items-center gap-2 px-4 py-1">
    <Feedback error message="Couldn’t confirm this agent started. Try again." />
    <Button type="button" size="sm" variant="secondary" disabled={start.isPending} onClick={() => start.mutate({ wanted: 'running' }, { onSuccess: () => client.setQueryData(key, false) })}>Start</Button>
  </div>
}

function Reopen({ thread, compact }: { thread: ThreadWithMessages; compact?: boolean }) {
  const settle = useSettle()
  const [state, setState] = useState<'pending' | 'unknown' | 'failed'>()
  const heading = useRef<HTMLElement | null>(null)
  // The button disappears before background list refreshes finish.
  useLayoutEffect(() => {
    if (thread.archived) return
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
    heading.current = null
    setState(undefined)
  }, [thread.archived])
  const reopen = async (button: HTMLButtonElement) => {
    if (state === 'pending') return
    heading.current = button.closest('[data-thread-view]')?.querySelector<HTMLElement>('[data-thread-title]') ?? null
    setState('pending')
    const result = await settle({ threads: [thread], settled: false, checkOnly: state === 'unknown' })
    if (!result.confirmed.length) {
      heading.current = null
      setState(result.unknown.length ? 'unknown' : 'failed')
    }
  }
  if (!thread.archived) return null
  return <span className={cn('flex flex-wrap items-center gap-2 text-[13px] text-mute', !compact && 'mx-auto w-full max-w-[768px] px-4 py-1')}>
    <span>Settled</span>
    <Button type="button" variant="link" aria-disabled={state === 'pending'} onClick={(event) => void reopen(event.currentTarget)} className="h-auto shrink-0 text-[13px] focus-visible:underline">{state === 'unknown' ? 'Check status' : 'Reopen'}</Button>
    <Feedback error={state === 'failed'} message="Couldn’t reopen this thread. Try again." />
    <Feedback error={state === 'unknown'} message="Couldn’t check whether this thread reopened. Check again." />
  </span>
}

function ThreadHead({ thread, phone }: { thread: ThreadWithMessages; phone: boolean }) {
  const renameButton = useRef<HTMLButtonElement>(null)
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const agents = useAgents().data
  const people = usePeople().data
  const me = useOwner()
  const ids = membersOf(thread)
  const names = ids.flatMap((id) => agents?.find((each) => each.id === id)?.name ?? [])
  const crewed = leadAsked({ said: thread.messages, lead: thread.lead }) ? `${names[0]} leads, with ${namesLine(names.slice(1))}` : `${namesLine(names.slice(1))}, with ${names[0]}`
  const coder = coderOf(thread.messages)
  const team = names.length > 1 ? crewed : names[0]
  const crew = coder ? CODER_LOOK[coder].name : team
  const faces = (size: 24 | 40) => coder ? <CoderMark coder={coder} size={size} /> : <ThreadFaces ids={ids} size={size} />
  const starter = thread.startedBy && (thread.startedBy === me ? 'you' : people?.find((person) => person.email === thread.startedBy)?.name ?? personName(thread.startedBy))
  const done = (title: string | null) => {
    setRenaming(false)
    const focusTitle = () => renameButton.current?.focus({ preventScroll: true })
    if (phone) requestAnimationFrame(focusTitle)
    else if (document.activeElement instanceof HTMLInputElement) {
      // A dialog restores focus to its popup for one frame when the field unmounts.
      const popup = document.activeElement.closest('[role=dialog]')
      requestAnimationFrame(() => {
        if (!popup && document.activeElement === document.body) focusTitle()
        if (popup) requestAnimationFrame(() => { if (document.activeElement === popup) focusTitle() })
      })
    }
    if (title) rename.mutate(title, { onError: () => setRenaming(true) })
    else rename.reset()
  }
  const title = rename.isPending ? rename.variables : shownTitle(thread.title)
  return <span className="absolute top-3 left-1/2 flex w-[min(560px,60%)] -translate-x-1/2 flex-col items-center gap-1 phone:static phone:max-w-full phone:w-auto phone:min-w-0 phone:translate-x-0">
    {phone && <Button ref={renameButton} type="button" variant="bare" title="Rename" onClick={() => setRenaming(true)} className="hidden h-11 max-w-full min-w-0 items-center gap-2 rounded-md px-2 text-base font-semibold text-ink hover:bg-hover phone:flex phone:justify-center">{faces(24)}<span className="truncate">{title}</span></Button>}
    <span className="contents phone:hidden">{faces(40)}</span>
    {renaming
      ? <RenameField title={thread.title} draft={rename.isError ? rename.variables : undefined} error={rename.isError ? 'Name wasn’t saved. Try again.' : undefined} onDone={done} className="h-8 max-w-[420px] text-center text-base font-semibold" />
      : !phone && <Button ref={renameButton} type="button" variant="bare" title="Rename" onClick={() => setRenaming(true)} className="h-8 max-w-full rounded-md px-2 text-base font-semibold text-ink hover:bg-hover phone:hidden"><span className="min-w-0 truncate">{title}</span></Button>}
    <span className="flex max-w-full min-w-0 items-center gap-1.5 text-[13px] text-mute phone:hidden">
      <span className="truncate">{[crew, starter && `started by ${starter}`].filter(Boolean).join(' · ')}</span>
      {!phone && <Reopen thread={thread} compact />}
      <SourceChip thread={thread} />
    </span>
  </span>
}

const SOURCE_ICON = { webhook: WebhookIcon, routine: Clock01Icon }

function SourceChip({ thread }: { thread: SourcedThread }) {
  const source = sourceOf(thread)
  if (source.platform === 'app') return null
  const text = source.label === source.word ? source.word : `${source.word} · ${source.label}`
  const body = <>{source.platform === 'webhook' || source.platform === 'routine' ? <I icon={SOURCE_ICON[source.platform]} size={12} /> : <PlaceIcon platform={source.platform} size={12} />}<span className="truncate">{text}</span></>
  const chip = 'inline-flex h-[22px] min-w-0 shrink items-center gap-1 rounded-full bg-soft px-2 text-xs text-body no-underline'
  return thread.origin?.url ? <a href={thread.origin.url} target="_blank" rel="noreferrer" className={cn(chip, 'hover:bg-mid')}>{body}</a> : <span className={chip}>{body}</span>
}

function useSeen({ agentId, threadId, count }: { agentId: string; threadId: string; count: number }) {
  const seeThread = useSeeThread()
  useEffect(() => {
    const see = () => { if (document.visibilityState === 'visible') void seeThread({ agentId, threadId }) }
    see()
    document.addEventListener('visibilitychange', see)
    return () => document.removeEventListener('visibilitychange', see)
  }, [agentId, threadId, count])
}

function ContinueBar({ thread }: { thread: SourcedThread }) {
  const place = thread.place
  const where = place ? PLATFORM_WORD[place.platform] ?? place.platform : 'the other app'
  return <div className="shrink-0 px-8 pb-5 transition-[padding] phone:px-3 phone:pb-3">
    <div className="mx-auto flex max-w-[768px] items-center gap-2.5 rounded-xl bg-sidebar py-2.5 pr-2.5 pl-3.5 text-sm text-body phone:flex-wrap">
      {place && <PlaceIcon platform={place.platform} size={16} />}
      <span className="min-w-0 flex-1">This conversation continues in {place?.chat_name ? placeName(place) : where}</span>
      {thread.continueUrl && <a href={thread.continueUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Open in {where}<span className="text-xs text-mute">↗</span></a>}
    </div>
  </div>
}

function ChatEmpty({ agent, suggest }: { agent: Agent; suggest?: (text: string) => void }) {
  const prompt = 'What can you do for me?'
  const state = agentState(agent)
  const note = {
    running: '',
    starting: `${agent.name} is waking up. Usually under 30 seconds. You can type now.`,
    no_seat: `${agent.name} needs a model to answer.`,
    setup_failed: `${agent.name} couldn’t start. OpenHut keeps trying.`,
    not_answering: `${agent.name} isn’t answering. It restarts on its own.`,
    asleep: '',
  }[state]
  const detail = state === 'not_answering' || state === 'setup_failed' ? agent.healthDetail : ''
  return <Welcome agent={agent}>
    {suggest && agent.profile === EGGHEAD.profile && !note && <Button type="button" variant="outline" className="mt-2 self-start rounded-full" onClick={() => suggest(prompt)}>{prompt}</Button>}
    {note && <p className="m-0 flex flex-wrap items-center gap-x-2 text-[13px] text-mute">{note}{state === 'no_seat' && <ModelStep agent={agent} />}</p>}
    {detail && <Details text={detail} />}
  </Welcome>
}

function ModelStep({ agent }: { agent: Agent }) {
  const admin = useIsAdmin()
  const providers = useProviders({ enabled: agent.canEdit })
  const connected = providers.data?.some((provider) => provider.connected && provider.models.some((model) => model.on))
  const link = 'text-ink underline underline-offset-2'
  if (connected && agent.canEdit) return <a href={agentPath({ agentId: agent.id, dialog: 'setup', detail: 'general' })} className={link}>Choose a model for {agent.name}</a>
  if (!admin) return <span>Ask a team admin to connect one.</span>
  return <a href="/settings/models" className={link}>Connect a model</a>
}

function Welcome({ agent, children }: { agent: Agent; children?: ReactNode }) {
  return <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5"><span className="-mt-1"><Face agent={agent} size={28} /></span><div className="flex min-w-0 flex-col gap-2">
    <div className="msg-t text-base/[22px]">
      <p>Hey! I’m {agent.name}.</p>
      <p>{agent.profile === EGGHEAD.profile ? 'I can help you plan a project or find the right agent for a task.' : agent.summary || 'Ask me anything, or tell me what my job is.'}</p>
    </div>
    {children}
  </div></div>
}

function Details({ text }: { text: string }) {
  return <Collapsible className="flex flex-col items-center gap-1.5 text-[13px]">
    <CollapsibleTrigger className="group/details inline-flex phone:min-h-11 pointer-coarse:min-h-11 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-mute hover:text-ink">Details<span className="[transition:transform_.15s] group-data-panel-open/details:rotate-90">›</span></CollapsibleTrigger>
    <CollapsibleContent><p className="m-0 max-w-[400px] rounded-lg bg-tint px-3 py-2 text-left font-mono text-xs [overflow-wrap:anywhere] text-body">{text}</p></CollapsibleContent>
  </Collapsible>
}

function closeKeyboard() {
  if (document.documentElement.hasAttribute('data-keyboard') && document.activeElement instanceof HTMLElement) document.activeElement.blur()
}


function PanelButton({ agent, thread, panel }: { agent: Agent; thread?: ThreadWithMessages; panel: PanelToggle }) {
  const pose = useAgentPose(agent)
  return <Tooltip label="Agent settings"><a href={agentPath({ agentId: agent.id, dialog: 'setup', detail: 'general' })} aria-label={`Open ${agent.name}’s settings`} className="absolute top-1.5 left-1/2 flex h-8 max-w-[50%] -translate-x-1/2 items-center gap-1.5 rounded-lg border-[0.5px] border-hair bg-card pr-3 pl-1 text-[13px] font-medium text-ink no-underline hover:bg-hover phone:hidden">
    {panel.title && thread ? <ThreadFaces ids={thread.members} size={24} /> : <Face agent={agent} state={pose} size={22} snug />}<span className="truncate">{panel.title ?? (thread && thread.id !== agent.id ? shownTitle(thread.title) : agent.name)}</span>
  </a></Tooltip>
}
