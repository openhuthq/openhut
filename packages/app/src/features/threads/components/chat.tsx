import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import * as z from 'zod/mini'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { ArrowDown02Icon, InformationCircleIcon, ArrowLeft01Icon, CheckmarkCircle02Icon, Clock01Icon, WebhookIcon } from '@hugeicons/core-free-icons'
import { openhut, type OpenHutAgent } from '@/lib/openhut'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { Alert } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ErrorNote } from '@/components/error-note'
import { I, ICON_BUTTON } from '@/components/kit'
import { useOwner, usePeople } from '@/lib/queries/people'
import { Glyph } from '@/components/glyph'
import { personName } from '@/lib/format'
import { membersOf, RenameField, ThreadFaces } from '@/features/threads/components/thread-list'
import { shownTitle } from '@/features/threads/sidebar'
import { usePhoneBack } from '@/lib/layout'
import { PHONE, useMedia } from '@/lib/media'
import { useLast } from '@/lib/motion'
import { agentState } from '@/components/status-badge'
import { isWaking, RetryApply, troubleOf, WAKING_FACE } from '@/components/agent-status'
import { useAgents } from '@/lib/queries/agents'
import { Face } from '@/components/agent-face'
import { joinsOf, taggedAgents } from '@/features/threads/members'
import { MOVED } from '@openhut/common/threads/thread.ts'
import { agentPath, threadRoute } from '@/config/paths'
import { navigate } from '@/lib/router'
import { saveFile, useCreateThread, useSeeThread, stopThread, useRetryReply, threadPath, useRenameThread, useThread, useUnarchiveThread, useTouchThread, type ThreadWithMessages } from '@/features/threads/api/threads'
import { PLATFORM_WORD, placeName, sourceOf, type SourcedThread } from '@/lib/places'
import { PlaceIcon } from '@/components/place-icon'
import { saidAfter } from '@/lib/said-after'
import { CardReply } from '@/features/threads/components/card'
import { plainError, toastError } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { AgentFavicon } from '@/components/agent-favicon'
import { stillPinned } from '@/lib/more-below'
import { namesLine, useJoinThread, usePresence } from '@/lib/thread-live'
import { webhookOf } from '@/features/threads/components/webhook-message'
import { ChatAsks, ChatFiles, Day, JoinedLine, Message, AgentReply, Authored, changesOf, workOf, uiMessageOf, type AgentMessage, type AskSlots } from '@/features/threads/components/messages'
import { Composer, ComposerSkeleton, ClearChat } from '@/features/threads/components/composer'
import { useAttachments, fileDrop } from '@/features/threads/components/file-drop'
import { retryableReply } from '@/features/threads/retry'
import { leadAsked, threadRows } from '@/features/threads/rows'
import { pendingStep, wakeTimer } from '@/features/threads/wake'

export type PanelToggle = { open: boolean; onToggle: () => void; title?: string; overview?: ReactNode; label?: string }

export function Chat({ agent, threadId, asks, actions, tools: after, onTitle, panel }: { agent: Agent; threadId: string; asks: AskSlots; actions?: ReactNode; tools?: ReactNode; onTitle?: () => void; panel?: PanelToggle }) {
  const tools = <>{actions}{after}</>
  const thread = useThread({ agentId: agent.id, threadId })
  const shown = useLast(thread.data)
  if (!shown) return <ChatFrame agent={agent} tools={tools} onTitle={onTitle} panel={panel} composer={<ComposerSkeleton />}><div className="m-auto"><ErrorNote message={thread.error?.message} /></div></ChatFrame>
  return <ThreadView key={shown.id} thread={shown} fetchedAt={thread.dataUpdatedAt} agent={agent} asks={asks} actions={actions} tools={after} onTitle={onTitle} panel={panel} />
}

function ThreadView({ thread, fetchedAt, agent, asks, actions, tools, onTitle, panel }: { thread: ThreadWithMessages; fetchedAt: number; agent: Agent; asks: AskSlots; actions: ReactNode; tools: ReactNode; onTitle?: () => void; panel?: PanelToggle }) {
  const touch = useTouchThread()
  const tagged = useRef<string[]>([])
  const transport = useMemo(() => new DefaultChatTransport<AgentMessage>({
    api: `${threadPath(thread.id)}/chat`,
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
    prepareReconnectToStreamRequest: () => ({ api: `${threadPath(thread.id)}/stream` }),
  }), [thread.id, agent.id])
  const [status, setStatus] = useState('')
  const chat = useChat<AgentMessage>({ id: thread.id, messages: thread.messages.map(uiMessageOf), transport, onData: (part) => { if (part.type === 'data-status') setStatus(part.data.text) }, onFinish: () => { setStatus(''); touch(thread) } })
  const attachments = useAttachments({ agentId: agent.id, threadId: thread.id })
  const files = useMemo(() => ({ agentId: agent.id, threadId: thread.id, save: (path: string) => void saveFile({ agentId: agent.id, threadId: thread.id, path }).catch(toastError) }), [agent.id, thread.id])
  const streaming = chat.status === 'submitted' || chat.status === 'streaming'
  const ready = !streaming
  const retryReply = useRetryReply({ agentId: agent.id, threadId: thread.id })
  const [retrying, setRetrying] = useState(0)
  const retries = useRef(new Map<string, { agentId: string; sent: Promise<unknown> }>())
  const busy = streaming || !!thread.activeTurn || thread.turns.length > 0 || retrying > 0 || retryReply.isPending
  const retryFor = (message: AgentMessage) => {
    const empty = message.role === 'assistant' && !message.parts.some((part) => part.type !== 'step-start')
    const at = thread.messages.findIndex((each) => each.id === message.id)
    const latest = at > thread.messages.map((each) => each.role).lastIndexOf('user')
    if (thread.readOnly || message.role !== 'assistant' || !latest || !(retryableReply(message) || empty || message.id === thread.messages.at(-1)?.id)) return undefined
    return () => {
      const agentId = typeof (message.metadata as { agentId?: unknown } | undefined)?.agentId === 'string' ? String((message.metadata as { agentId: string }).agentId) : thread.lead
      flushSync(() => setRetrying((count) => count + 1))
      const sent = retryReply.mutateAsync(message.id).catch(toastError).finally(() => { retries.current.delete(message.id); setRetrying((count) => count - 1) })
      retries.current.set(message.id, { agentId, sent })
      return sent
    }
  }
  useJoinThread(thread.id)
  const me = useOwner()
  useEffect(() => { if (ready) chat.setMessages(thread.messages.map(uiMessageOf)) }, [thread.messages])
  useEffect(() => { if (ready && thread.activeTurn) void chat.resumeStream() }, [thread.activeTurn, fetchedAt, ready])
  useSeen({ agentId: agent.id, threadId: thread.id, count: thread.messages.length })
  const send = (text: string, people: string[] = []) => {
    touch(thread)
    const files = attachments.items.flatMap(({ file }) => file ? [{ type: 'file' as const, mediaType: file.mediaType, filename: file.name, url: file.path }] : [])
    tagged.current = people
    void chat.sendMessage(files.length ? { text, files } : { text })
    attachments.clear()
  }
  const retry = () => void (thread.activeTurn ? chat.resumeStream() : chat.regenerate())
  const stored = thread.messages.map(uiMessageOf)
  const storedIds = new Set(stored.map((message) => message.id))
  const tail = chat.messages.at(-1)
  const live = streaming && tail?.role === 'assistant' && !storedIds.has(tail.id) ? tail : undefined
  const optimistic = chat.messages.filter((message) => message.role === 'user').slice(stored.filter((message) => message.role === 'user').length)
  const agents = useAgents().data
  const wakes = useRef(wakeTimer()).current
  const rows = threadRows({ stored, live, optimistic, lead: thread.lead, turns: thread.turns, busy })
  const shown = rows.flatMap((row) => row.kind === 'message' && (agent.runsHere || row.message.role === 'user' || row.message.parts.some((part) => part.type !== 'step-start') || !row.live) ? [row.message] : [])
  const last = shown.at(-1)
  const streamFailure = chat.error && !busy && last?.role === 'assistant' ? plainError(chat.error.message) : undefined
  const mine = [...shown].reverse().find((message) => message.role === 'user' && !webhookOf(message.metadata) && (z.safeParse(Authored, message.metadata).data?.author ?? me) === me)
  const said = saidAfter(shown)
  const livePresence = usePresence(thread.id).agent
  const nameOf = (id: string) => agents?.find((each) => each.id === id)?.name
  const joins = joinsOf({ messages: shown, lead: thread.lead })
  const lead = nameOf(thread.lead)
  const phone = useMedia(PHONE)
  const placeholder = thread.members.length > 1 && lead ? (phone ? `Message ${lead}` : `Message ${lead}, or tag an agent with @`) : undefined
  const joined = (ids: string[]) => ids.map((id) => { const name = nameOf(id); return name && <JoinedLine key={id} name={name} /> })
  const stopOne = thread.members.length > 1 ? (only: string) => {
    const pending = [...retries.current.values()].filter((each) => each.agentId === only).map((each) => each.sent)
    return Promise.all(pending).then(() => stopThread({ agentId: agent.id, threadId: thread.id, only })).catch(toastError)
  } : undefined
  const clear = !phone && agent.canEdit && chat.messages.length > 0 && <ClearChat agent={agent} threadId={thread.id} attachments={attachments} disabled={busy || attachments.uploading} />
  return <ChatAsks value={asks}><ChatFiles value={files}><CardReply value={thread.readOnly ? undefined : (text) => { if (busy) return false; send(text); return true }}><ChatFrame agent={agent} thread={thread} tools={<>{actions}{tools}</>} onTitle={onTitle} panel={panel} onFiles={attachments.add} composer={thread.readOnly ? <ContinueBar thread={thread} /> : <Composer agent={agent} threadId={thread.id} busy={busy} quiet={!chat.messages.length} answered={last?.role === 'assistant'} attachments={attachments} clear={clear} placeholder={placeholder} members={thread.members} onSend={send} onStop={() => void stopThread({ agentId: agent.id, threadId: thread.id }).catch(toastError)} />}>
    {rows.length ? <>
      {thread.id === agent.id && <><Welcome agent={agent} /><Day iso={thread.updatedAt} /></>}
      {rows.map((row) => {
        if (row.kind === 'pending') {
          const other = agents?.find((each) => each.id === row.agentId) ?? (row.agentId === agent.id ? agent : undefined)
          if (!other) return null
          const watched = livePresence.agentId === row.agentId && livePresence.state !== 'idle'
          const startedAt = thread.turns.find((turn) => turn.agentId === row.agentId)?.startedAt
          const wakingNow = row.state === 'starting' && !watched && waking(other)
          wakes.pending({ agentId: row.agentId, waking: wakingNow, at: startedAt ? Date.parse(startedAt) : Date.now() })
          return <AgentReply key={`pending-${row.agentId}`} agent={other} named={thread.members.length > 1} threadId={thread.id} startedAt={thread.turns.find((turn) => turn.agentId === row.agentId)?.startedAt} message={{ id: `pending-${row.agentId}`, role: 'assistant', parts: [] }} step={pendingStep({ queued: row.state === 'queued', watched, status, waking: wakingNow, name: other.name })} live onStop={stopOne && (() => stopOne(row.agentId))} />
        }
        const message = row.message
        const index = shown.indexOf(message)
        if (index < 0) return null
        const author = authorOf(message, thread.lead)
        if (row.live) wakes.replied({ agentId: author, at: Date.now() })
        const took = message.role === 'assistant' && message === [...shown].reverse().find((each) => each.role === 'assistant' && authorOf(each, thread.lead) === author) ? wakes.took(author) : undefined
        return <Fragment key={message.id}>{joined(joins[index]?.before ?? [])}{took !== undefined && <StartedLine seconds={took} />}<Message agent={agent} thread={thread} message={message} said={(text) => said(index, text)} seen={message === mine} live={row.live || retries.current.has(message.id)} step={row.live && status ? status : retries.current.has(message.id) ? `Starting ${nameOf(authorOf(message, thread.lead)) ?? agent.name}…` : undefined} failure={message === last && streamFailure ? streamFailure : undefined} onRetry={row.live || retries.current.has(message.id) ? undefined : retryFor(message)} onStop={(row.live || retries.current.has(message.id)) && busy ? stopOne : undefined} />{joined(joins[index]?.after ?? [])}</Fragment>
      })}
    </> : thread.id === agent.id && <ChatEmpty agent={agent} />}
    <asks.Pending agent={agent} threadId={thread.id} shown={new Set(chat.messages.flatMap(changesOf))} />
    {!agent.runsHere && !busy && last?.role === 'user' && !troubleOf(agent) && <p className="m-0 text-right text-[12.5px] text-mute">{agent.runsNowhere ? `No computer runs ${agent.name} now. ${agent.canManage ? 'Run it here to get an answer.' : `Ask an admin to run ${agent.name} on their computer.`}` : `Sent to ${agent.runsOnName ?? 'your other computer'}. ${agent.name} answers when it’s on.`}</p>}
    {chat.error && !busy && !streamFailure && !(last && workOf(last)?.error) && <Alert variant="error-outline" role="alert"><span>{plainError(chat.error.message)}</span><Button type="button" variant="secondary" size="sm" className="ml-auto" onClick={retry}>Try again</Button></Alert>}
  </ChatFrame></CardReply></ChatFiles></ChatAsks>
}

export function NewChat({ agent, tools, panel }: { agent: Agent; tools?: ReactNode; panel?: PanelToggle }) {
  const agents = useAgents().data ?? []
  const create = useCreateThread()
  const attachments = useAttachments({ agentId: agent.id, threadId: agent.id })
  const send = (text: string, people: string[]) => {
    const files = attachments.items.flatMap(({ file }) => file ? [{ path: file.path, name: file.name, mediaType: file.mediaType }] : [])
    create.mutate({ agentIds: [...new Set([agent.id, ...taggedAgents({ text, agents })])], text, ...(people.length ? { people } : {}), ...(files.length ? { files } : {}) }, { onError: toastError })
  }
  return <ChatFrame agent={agent} tools={tools} panel={panel} onFiles={attachments.add}
    composer={<Composer agent={agent} threadId={agent.id} busy={create.isPending} quiet attachments={attachments} placeholder={`Start a new thread with ${agent.name}`} onSend={send} onStop={() => undefined} />}>
    <title>{`New thread · ${agent.name} · OpenHut`}</title>
    <p className="m-auto text-[15px] text-mute transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none">New thread with {agent.name}</p>
  </ChatFrame>
}

function ChatFrame({ agent, thread, composer, tools, onTitle, panel, onFiles, children }: { agent: Agent; thread?: ThreadWithMessages; composer?: ReactNode; tools?: ReactNode; onTitle?: () => void; panel?: PanelToggle; onFiles?: (files: File[]) => void; children: ReactNode }) {
  const back = usePhoneBack()
  const log = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const lastTop = useRef(0)
  const [away, setAway] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const stick = () => {
    const element = log.current
    if (!element || !pinned.current) return
    element.scrollTop = element.scrollHeight
    lastTop.current = element.scrollTop
  }
  useLayoutEffect(stick)
  useLayoutEffect(() => {
    const element = log.current
    if (!element) return
    const observer = new ResizeObserver(stick)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    pinned.current = true
    setAway(false)
    stick()
  }, [thread?.id])
  const head = thread && thread.id !== agent.id
  return <section data-thread-view className="flex min-w-0 flex-1 flex-col bg-canvas" {...fileDrop(onFiles)}>
    <title>{`${agent.name} · OpenHut`}</title>
    <AgentFavicon agent={agent} dot={!!thread?.waiting} />
    <div data-compact={scrolled || undefined} className={cn('group/head still relative flex shrink-0', panel ? 'h-[60px]' : 'h-[116px]', 'items-start gap-2 px-4 pt-3 phone:grid phone:grid-cols-[1fr_auto_1fr] phone:px-4', head ? 'phone:h-auto phone:grid-cols-[44px_minmax(0,1fr)_44px] phone:items-start phone:pb-2 phone:data-compact:items-center phone:in-data-keyboard:items-center' : 'phone:h-16 phone:items-center phone:pt-0')}>
      <Button type="button" variant="bare" aria-label="All agents" className={cn(ICON_BUTTON, 'float hidden size-11 justify-self-start rounded-full bg-card text-ink phone:grid')} onClick={back}><I icon={ArrowLeft01Icon} size={20} /></Button>
      {onTitle && !head
        ? <Button type="button" variant="bare" className="float flex h-10 min-w-0 items-center gap-2 rounded-full bg-card pr-4 pl-1.5 text-ink" onClick={onTitle}><Face agent={agent} size={28} /><span className="truncate text-[16px] font-semibold">{agent.name}</span></Button>
        : <>{agent.applyError && !agent.applying && agentState(agent) !== 'running' && <RetryApply agent={agent} />}</>}
      {head && (panel ? <span className="hidden phone:contents"><ThreadHead thread={thread} /></span> : <ThreadHead thread={thread} />)}
      {panel && head && !panel.title && <a href={agentPath({ agentId: agent.id })} className="float flex h-[33px] shrink-0 items-center gap-1 rounded-full border-[0.5px] border-hair bg-card pr-3.5 pl-2 text-[14px] font-medium text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)] phone:hidden"><I icon={ArrowLeft01Icon} size={17} />Main chat</a>}
      {panel && <PanelButton agent={agent} thread={thread} panel={panel} />}
      {!panel && !onTitle && (!thread || thread.id === agent.id) && <span className="absolute top-3 left-1/2 flex max-w-[50%] -translate-x-1/2 flex-col items-center gap-2 phone:hidden">
        <a href={agentPath(agent.canEdit ? { agentId: agent.id, dialog: 'customize' } : { agentId: agent.id, dialog: 'setup', detail: 'general' })} aria-label={agent.canEdit ? `Customize ${agent.name}` : `Set up ${agent.name}`} title={agent.canEdit ? 'Customize' : undefined} className="rounded-full"><Face agent={agent} size={56} className={cn(isWaking(agent) && WAKING_FACE)} /></a>
        <a href={agentPath({ agentId: agent.id, dialog: 'setup', detail: 'general' })} aria-label={`Set up ${agent.name}`} className="max-w-full truncate rounded-full border-[0.5px] border-hair bg-card px-3.5 py-1.5 text-[14px]/[20px] font-medium text-ink no-underline shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]">{agent.name}{isWaking(agent) && <span className="font-normal text-mute"> Waking up</span>}</a>
      </span>}
      <span className="float ml-auto flex items-center gap-0.5 phone:col-start-3 phone:h-11 phone:min-w-11 phone:justify-center phone:justify-self-end phone:rounded-full phone:bg-card phone:px-0 phone:[&>*]:size-11">{tools}</span>
    </div>
    <div ref={log} className={cn(away ? 'fade-tb' : 'fade-t', 'flex flex-1 flex-col overflow-auto px-8 py-5 transition-[padding] [scrollbar-gutter:stable_both-edges] phone:px-4')} aria-live="polite" onTouchMove={closeKeyboard} onClick={(event) => { if (!(event.target as Element).closest('a, button, input, textarea, [role=button], [role=menuitem]')) closeKeyboard() }} onScroll={(event) => {
      const element = event.currentTarget
      pinned.current = stillPinned({ pinned: pinned.current, scrollHeight: element.scrollHeight, scrollTop: element.scrollTop, clientHeight: element.clientHeight, lastTop: lastTop.current })
      lastTop.current = element.scrollTop
      setAway(!pinned.current)
      setScrolled(element.scrollTop > 8)
    }}>
      <div className="mx-auto flex w-full max-w-[768px] flex-1 flex-col gap-7 phone:gap-5">{children}</div>
    </div>
    {away && <div className="relative h-0 px-8 phone:px-3"><div className="relative mx-auto max-w-[768px]">
      <Button type="button" variant="bare" aria-label="Scroll to the latest message" title="Scroll to bottom" className="absolute -top-12 left-1/2 grid size-9 -translate-x-1/2 place-items-center rounded-full border border-hair bg-card text-ink shadow-pop hover:bg-hover"
        onClick={() => log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })}><I icon={ArrowDown02Icon} size={18} /></Button>
    </div></div>}
    {composer}
  </section>
}

function ThreadHead({ thread }: { thread: ThreadWithMessages }) {
  const [renaming, setRenaming] = useState(false)
  const rename = useRenameThread(thread)
  const unarchive = useUnarchiveThread(thread)
  const agents = useAgents().data
  const people = usePeople().data
  const me = useOwner()
  const ids = membersOf(thread)
  const names = ids.flatMap((id) => agents?.find((each) => each.id === id)?.name ?? [])
  const crewed = leadAsked({ said: thread.messages, lead: thread.lead }) ? `${names[0]} leads, with ${namesLine(names.slice(1))}` : `${namesLine(names.slice(1))}, with ${names[0]}`
  const crew = names.length > 1 ? crewed : names[0]
  const starter = thread.startedBy && (thread.startedBy === me ? 'you' : people?.find((person) => person.email === thread.startedBy)?.name ?? personName(thread.startedBy))
  const done = (title: string | null) => {
    setRenaming(false)
    if (title) rename.mutate(title, { onError: toastError })
  }
  const full = 'phone:group-data-compact/head:hidden phone:in-data-keyboard:hidden'
  return <span className="absolute top-3 left-1/2 flex w-[min(560px,60%)] -translate-x-1/2 flex-col items-center gap-1 phone:static phone:col-start-2 phone:w-auto phone:min-w-0 phone:translate-x-0">
    <span className="hidden h-11 max-w-full min-w-0 items-center gap-2 phone:group-data-compact/head:flex phone:in-data-keyboard:flex"><ThreadFaces ids={ids} size={24} /><span className="truncate text-[16px] font-semibold text-ink">{shownTitle(thread.title)}</span></span>
    <span className={cn('contents', full)}><ThreadFaces ids={ids} size={40} /></span>
    {renaming
      ? <RenameField title={thread.title} onDone={done} className="h-8 max-w-[420px] text-center text-[16px] font-semibold" />
      : <Button type="button" variant="bare" title="Rename" onClick={() => setRenaming(true)} className={cn('h-8 max-w-full rounded-md px-2 text-[16px] font-semibold text-ink hover:bg-hover', full)}><span className="truncate">{rename.isPending ? rename.variables : shownTitle(thread.title)}</span></Button>}
    <span className={cn('flex max-w-full min-w-0 items-center gap-1.5 text-[12.5px] text-mute phone:flex-wrap phone:justify-center', full)}>
      <span className="truncate phone:line-clamp-2 phone:text-center phone:whitespace-normal phone:text-balance">{[crew, starter && `started by ${starter}`, thread.archived && 'Archived'].filter(Boolean).join(' · ')}</span>
      {thread.archived && <Button type="button" variant="text" disabled={unarchive.isPending} onClick={() => unarchive.mutate(undefined, { onError: toastError })} className="h-auto shrink-0 text-[12.5px]">Unarchive</Button>}
      <SourceChip thread={thread} />
    </span>
  </span>
}

const SOURCE_ICON = { webhook: WebhookIcon, routine: Clock01Icon }

function SourceChip({ thread }: { thread: SourcedThread }) {
  const source = sourceOf(thread)
  if (source.platform === 'app') return null
  const text = source.label === source.word ? source.word : `${source.word} · ${source.label}`
  const body = <>{source.platform === 'discord' ? <Glyph name="discord" size={12} /> : <I icon={SOURCE_ICON[source.platform]} size={12} />}<span className="truncate">{text}</span></>
  const chip = 'inline-flex h-[22px] min-w-0 shrink items-center gap-1 rounded-full bg-soft px-2 text-[12px] text-body no-underline'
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
    <div className="mx-auto flex max-w-[768px] items-center gap-2.5 rounded-xl bg-sidebar py-2.5 pr-2.5 pl-3.5 text-[13.5px] text-body phone:flex-wrap">
      {place && <PlaceIcon platform={place.platform} size={16} />}
      <span className="min-w-0 flex-1">This conversation continues in {place?.chat_name ? placeName(place) : where}</span>
      {thread.continueUrl && <a href={thread.continueUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Open in {where}<span className="text-[11px] text-mute">↗</span></a>}
    </div>
  </div>
}

function useOffline(agent: Agent) {
  const home: OpenHutAgent | undefined = useAgents().data?.find((each) => each.id === agent.id)
  return home && !home.online
}

function ChatEmpty({ agent }: { agent: Agent }) {
  const state = agentState(agent)
  const offline = useOffline(agent)
  const note = offline ? `${agent.name}’s computer is offline. It answers when it’s back.` : {
    running: '',
    starting: `${agent.name} is waking up. Usually under 30 seconds. You can type now.`,
    no_seat: `${agent.name} needs a model to answer.`,
    setup_failed: `${agent.name} couldn’t start. OpenHut keeps trying.`,
    not_answering: `${agent.name} isn’t answering. It restarts on its own.`,
    asleep: '',
    missing: `${agent.name} stopped. It comes back within 30 seconds.`,
  }[state]
  const detail = state === 'not_answering' || state === 'setup_failed' ? agent.healthDetail : ''
  return <Welcome agent={agent}>{note && <p className="m-0 flex flex-wrap items-center gap-x-2 text-[13px] text-mute">{note}{state === 'no_seat' && <a href="/settings/models" className="text-ink underline underline-offset-2">Connect a model</a>}</p>}{detail && <Details text={detail} />}</Welcome>
}

function Welcome({ agent, children }: { agent: Agent; children?: ReactNode }) {
  return <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5"><span className="-mt-1"><Face agent={agent} size={28} className={cn(isWaking(agent) && WAKING_FACE)} /></span><div className="flex min-w-0 flex-col gap-2">
    <div className="msg-t text-sm">
      <p>Hey! I’m {agent.name}.</p>
      <p>{agent.summary || 'Ask me anything, or tell me what my job is.'}</p>
    </div>
    {children}
  </div></div>
}

function waking(agent: Agent): boolean {
  const state = agentState(agent)
  return state === 'asleep' || state === 'starting'
}

function StartedLine({ seconds }: { seconds: number }) {
  return <div className="-mb-4 flex min-w-0 items-center gap-1.5 text-[13px]/[18px] text-mute phone:-mb-2" role="status"><I icon={CheckmarkCircle02Icon} size={14} className="text-pass" />Woke up<span>· {seconds}s</span></div>
}

function Details({ text }: { text: string }) {
  return <Collapsible className="flex flex-col items-center gap-1.5 text-[13px]">
    <CollapsibleTrigger className="group/details inline-flex cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-mute hover:text-ink">Details<span className="[transition:transform_.15s] group-data-panel-open/details:rotate-90">›</span></CollapsibleTrigger>
    <CollapsibleContent><p className="m-0 max-w-[400px] rounded-lg bg-tint px-3 py-2 text-left font-mono text-[12px]/[1.5] [overflow-wrap:anywhere] text-body">{text}</p></CollapsibleContent>
  </Collapsible>
}

function closeKeyboard() {
  if (document.documentElement.hasAttribute('data-keyboard') && document.activeElement instanceof HTMLElement) document.activeElement.blur()
}


function authorOf(message: { metadata?: unknown }, lead: string): string {
  const id = (message.metadata as { agentId?: unknown } | undefined)?.agentId
  return typeof id === 'string' ? id : lead
}

function PanelButton({ agent, thread, panel }: { agent: Agent; thread?: ThreadWithMessages; panel: PanelToggle }) {
  const [shown, setShown] = useState(false)
  const button = <Button type="button" variant="bare" aria-label={panel.label ?? (panel.open ? `Hide ${panel.title ?? agent.name}'s panel` : `Show ${panel.title ?? agent.name}'s panel`)} aria-expanded={panel.open} onClick={panel.overview ? undefined : panel.onToggle}
        className={cn('group/pill absolute top-[11px] left-1/2 flex h-[38px] max-w-[50%] -translate-x-1/2 items-center gap-2 rounded-full border-[0.5px] pr-3.5 pl-1.5 text-[14px] font-medium text-ink transition-[background-color,box-shadow,border-color] duration-300 phone:hidden', panel.open ? 'border-transparent bg-picked hover:bg-picked' : 'border-hair bg-card shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)]')}>
        {panel.title && thread ? <ThreadFaces ids={thread.members} size={24} /> : <Face agent={agent} size={24} snug className={cn(isWaking(agent) && WAKING_FACE)} />}<span className="truncate">{panel.title ?? agent.name}</span>{!panel.title && isWaking(agent) && <span className="shrink-0 font-normal text-mute">Waking up</span>}<span className="-mr-1.5 -ml-2 flex w-0 shrink-0 justify-end overflow-hidden text-mute opacity-0 transition-[width,margin,opacity] duration-150 ease-out group-hover/pill:ml-0 group-hover/pill:w-3.5 group-hover/pill:opacity-100 group-focus-visible/pill:ml-0 group-focus-visible/pill:w-3.5 group-focus-visible/pill:opacity-100 motion-reduce:transition-none"><I icon={InformationCircleIcon} size={14} /></span></Button>
  if (!panel.overview) return button
  return <Popover open={shown} onOpenChange={setShown}>
    <PopoverTrigger render={button} />
    <PopoverContent align="center" sideOffset={8} aria-label={`${agent.name} overview`} className="w-[320px] max-w-[320px] origin-(--transform-origin) gap-0 rounded-lg p-3 pt-5 transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none">
      <div onClick={(event) => { if ((event.target as Element).closest('a,button')) setShown(false) }}>{panel.overview}</div>
    </PopoverContent>
  </Popover>
}
