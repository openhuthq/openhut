import { CODER_LOOK } from '@openhut/common/bots/coder.ts'
import { CoderMark } from '@/components/coder-mark'
import { Textarea } from '@/components/ui/textarea'
import { useMutation, useQuery } from '@tanstack/react-query'
import { StartedRun } from '@openhut/common/threads/delegation.ts'
import { activityPreview, activityRuns, executionSteps, historyPath } from '@openhut/common/threads/activity.ts'
import { request } from '@/lib/api-client'
import * as z from 'zod/mini'
import { LoadError } from '@/components/error-note'
import { ChatFiles, Message, uiMessageOf, type BotMessage } from './messages'
import type { ThreadWithMessages } from '@/db/threads'
import { createContext, useState, type ReactNode } from 'react'
import { messageSource } from '@/features/threads/message-source'
import { SourceLine } from '@/features/threads/components/message-source'
import { ThreadAction } from '@/features/threads/components/thread-head'
import { ArrowRight01Icon, Message01Icon, PanelRightIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { threadPreview } from '@/features/threads/run-activity'
import { replyText } from '@openhut/common/threads/reply.ts'
import { threadActivity } from '@openhut/common/threads/destination.ts'
import { Face } from '@/components/bot-face'
import { PersonFace } from '@/components/person-face'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { threadRoute } from '@/config/paths'
import { useBots } from '@/db/bots'
import { usePeople } from '@/db/people'
import { busyNow } from '@/db/presence'
import { useThread } from '@/db/threads'
import { membersOf } from '@/features/threads/components/thread-list'
import { markOf, type RowStatus, rowStatus, shownTitle, unread } from '@/features/threads/thread-row'
import { ago, personName } from '@/lib/format'
import { navigate, usePath } from '@/lib/router'
import type { SourcedThread } from '@/lib/places'
import { cn } from '@/lib/utils'

export const SourceMessage = createContext(false)

export const ReplyInThread = createContext<(() => void) | undefined>(undefined)

export function MessageThread({ bot, message, children, select, thread }: { thread?: SourcedThread; select: (id: string) => void; bot: Bot; message: BotMessage; children: ReactNode }) {
  const shown = thread && (thread.progress || thread.archived || !!thread.replies || !!thread.activeWork || thread.status === 'needs')
  const source = message.role === 'user' && messageSource(message.metadata, thread?.origin)
  const prompt = message.role === 'user'
  const reply = shown ? () => navigate(threadRoute({ botId: thread.agentId, threadId: thread.id })) : undefined
  if (source && thread && thread.source !== 'app' && message.parts.every(part => part.type === 'text')) {
    return <SourceGroup bot={bot} source={source} thread={thread} title={replyText(message.parts)} />
  }
  const grouped = prompt && shown && thread.source === 'app' && (thread.progress || thread.replyCoders?.length)
  const content = source ? <SourceMessage value={true}>{children}</SourceMessage> : children
  return <ReplyInThread value={reply}><div className="relative flex min-w-0 flex-col gap-1">
    {source && <SourceLine source={source} at={thread?.createdAt} title={replyText(message.parts)} />}
    <div className={cn('flex min-w-0 flex-col gap-1', source && 'ml-3.5 border-l border-mid pl-6')}>
      {content}
      {grouped && thread ? <SourceGroup bot={bot} thread={thread} title={replyText(message.parts)} />
        : shown && <ThreadLine thread={thread} answers={prompt} />}
      {!grouped && shown && prompt && !thread.archived && <Press className="self-start py-1 text-caption text-hue-blue" onClick={() => select(thread.id)}>Follow up</Press>}
    </div>
  </div></ReplyInThread>
}

function ThreadLine({ thread, answers }: { thread: SourcedThread; answers: boolean }) {
  const replies = thread.replies ?? 0
  const bots = useBots().data ?? []
  const people = usePeople().data ?? []
  const href = threadRoute({ botId: thread.agentId, threadId: thread.id })
  const path = usePath()
  const open = path === href || path.startsWith(`${href}/`)
  const status = rowStatus({ thread, working: busyNow(thread.id) })
  const now = thread.archived ? 'Done' : threadActivity(thread) ?? (replies ? `Last reply ${ago(thread.lastReplyAt ?? thread.updatedAt)} ago` : 'Working')
  const tag = tagOf({ thread, status, needs: status !== 'stopped' && markOf({ thread, status }) === 'needs' })
  const { text, by } = threadPreview(thread)
  const speaker = bots.find((bot) => bot.id === by)
  const others = membersOf(thread).filter((id) => id !== thread.lead && (!answers || id !== by)).flatMap((id) => bots.find((bot) => bot.id === id) ?? [])
  const count = `${replies} ${replies === 1 ? 'reply' : 'replies'}`
  const label = [`Open thread: ${shownTitle(thread.title)}`, count, tag?.text ?? now].join(', ')
  return <div className={cn('relative flex min-w-0 animate-bubble items-start gap-2.5', open && 'w-fit max-w-full rounded-lg bg-picked ring-[6px] ring-picked')}>
    {answers && by !== thread.lead && (speaker ? <Face bot={speaker} size={28} /> : <PersonFace email={by} name={people.find((each) => each.email === by)?.name || personName(by)} size={28} />)}
    <span className="flex min-w-0 flex-1 flex-col items-start">
      {answers && thread.progress && thread.progress.state !== 'blocked' && !thread.archived && <span className="line-clamp-2 text-caption text-mute">{thread.progress.waitingOn || thread.progress.steps.find(step => !step.done)?.text}</span>}
      {answers && text && <span className="line-clamp-2 max-w-[600px] text-sm text-body [overflow-wrap:anywhere]">{text}</span>}
      <span className="flex max-w-full flex-wrap items-center gap-x-2">
        <a href={href} aria-current={open || undefined} aria-label={label} className="flex h-7 min-w-0 max-w-full items-center gap-2 text-caption text-mute no-underline after:absolute after:inset-0 phone:min-h-10">
          {others.length > 0 && <span className="flex shrink-0 items-center gap-1">
            {others.slice(0, 4).map((bot) => <Face key={bot.id} bot={bot} size={18} />)}
          </span>}
          {(replies > 0 || thread.archived) && <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-hue-blue">{count}<I icon={open ? PanelRightIcon : ArrowRight01Icon} size={14} /></span>}
          {open ? <span className="truncate text-xs">Viewing thread</span> : tag ? <span className={cn('truncate text-xs font-medium', tag.tone)}>{tag.text}</span> : !thread.archived && <span className="truncate">{now}</span>}
          {unread(thread) && !open && !thread.archived && <i aria-label="New" className="size-1.5 shrink-0 rounded-full bg-unread" />}
        </a>
        {thread.archived && !open && <span className="relative"><ThreadAction thread={thread} onReopen={() => navigate(href)} /></span>}
      </span>
    </span>
  </div>
}

function tagOf({ thread, status, needs }: { thread: SourcedThread; status: RowStatus; needs: boolean }) {
  if (thread.archived) return undefined
  if (thread.progress?.state === 'blocked') return { text: 'Paused', tone: 'text-mute' }
  if (status === 'failed') return { text: 'Couldn’t finish', tone: 'text-fail' }
  return needs ? { text: 'Waiting for input', tone: 'text-hue-amber' } : undefined
}

const Draft = z.object({ id: z.string(), name: z.string(), text: z.string(), channel: z.string(), root: z.string() })
const SavedRun = z.extend(StartedRun, { status: z.nullable(z.string()) })
const Page = z.object({ runs: z.optional(z.array(SavedRun)), draft: z.optional(Draft), before: z.optional(z.string()), entries: z.array(z.object({ id: z.string(), author: z.string(), at: z.string(), text: z.string() })) })

function SourceGroup({ bot, thread, source, title }: { bot: Bot; thread: SourcedThread; source?: NonNullable<ReturnType<typeof messageSource>>; title: string }) {
  const state = thread.progress?.state
  const coder = thread.replyCoders?.[0]
  const label = thread.archived ? 'Settled' : thread.activeWork ? 'Working' : state === 'blocked' ? 'Paused' : state === 'needs_you' ? 'Waiting for input' : state === 'in_review' ? 'In review' : state === 'done' ? 'Finished' : 'Activity'
  const step = thread.milestones?.[0]
  const detail = thread.activeWork ? step ? `${step.done}/${step.total} · ${step.now}` : thread.progress?.steps.find(s => !s.done)?.text || thread.preview
    : thread.progress?.waitingOn || activityPreview(thread)
  const href = threadRoute({ botId: bot.id, threadId: thread.id })
  const heading = shownTitle(source ? title || thread.title : thread.title)
  return <Press onClick={() => navigate(href)}
    className={cn(!source && 'mt-3', 'group/activity flex min-w-0 max-w-full flex-col items-stretch gap-2 self-start rounded-none py-1 text-left')}>
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-mute">
      {source ? <SourceLine source={source} at={thread.source === 'routine' ? thread.lastReplyAt ?? thread.createdAt : thread.createdAt} title={heading} linked={false} /> : <>
        <span className="grid w-7 shrink-0 place-items-center">{coder ? <CoderMark coder={coder} size={19} /> : <I icon={Message01Icon} size={18} />}</span>
        <span className="text-sm font-medium text-ink">{coder ? CODER_LOOK[coder].name : bot.name}</span>
      </>}
      {label !== 'Activity' && <span className={cn('inline-flex shrink-0 items-center gap-1', label === 'Working' && 'font-medium text-hue-blue', label === 'In review' && 'font-medium text-hue-green')}>
        {(state === 'done' || thread.archived) && <I icon={Tick02Icon} size={14} className="text-pass" />}{label}
      </span>}
      {!source && <span className="text-xs">{ago(thread.updatedAt)} ago</span>}
      {unread(thread) && <span className="size-1.5 shrink-0 rounded-full bg-unread" aria-label="New" />}
    </span>
    <span className="ml-[13px] flex min-w-0 max-w-[68ch] flex-col gap-1.5 border-l-2 border-mid pl-[21px] transition-colors group-hover/activity:border-mute group-focus-visible/activity:border-mute">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="line-clamp-2 text-sm font-medium text-ink wrap-anywhere">{heading}</span>
        <I icon={ArrowRight01Icon} size={14} className="shrink-0 text-mute group-hover/activity:text-ink" />
      </span>
      {detail && detail !== heading && detail !== title && <span className="line-clamp-2 text-sm text-body wrap-anywhere">{detail}</span>}
      {!!thread.replies && (thread.replies > 1 || thread.source === 'routine') && <span className="text-caption text-hue-blue">{thread.replies === 1 ? '1 reply' : `${thread.replies} replies`}</span>}
    </span>
  </Press>
}

export function TaskHistory({ bot, thread }: { bot: Bot; thread: ThreadWithMessages }) {
  const page = useQuery({
    queryKey: ['history', thread.id, thread.updatedAt, 'summary'],
    queryFn: () => request({ schema: Page, of: bot.id, path: historyPath(thread.id) }),
  })
  const runs = activityRuns(thread.messages, page.data?.runs)
  const draft = page.data?.draft
  return <>
    {page.isError && <LoadError of={page} />}
    {runs.map(run => <div key={run.id} className="flex min-w-0 flex-col gap-4">
      {(runs.length > 1 || thread.source !== 'app') && <div className="flex items-center gap-2 text-sm font-medium"><CoderMark coder={run.coder} size={16} />{run.title}</div>}
      <Execution bot={bot} id={run.id} />
    </div>)}
    {draft && <ReviewReply key={draft.id} thread={thread} draft={draft} />}
    {thread.source === 'slack' && thread.continueUrl && <a className="self-start text-caption text-hue-blue" href={thread.continueUrl} target="_blank" rel="noreferrer">Open in Slack</a>}
  </>
}

function Execution({ bot, id }: { bot: Bot; id: string }) {
  const query = useThread({ botId: bot.id, threadId: id })
  const thread = query.data
  if (!thread) return query.error ? <LoadError of={query} /> : <span role="status" className="text-sm text-mute">Loading activity…</span>
  const replies = thread.messages.filter(message => message.role === 'assistant')
  const steps = executionSteps(thread)
  return <ChatFiles value={{ agentId: bot.id, threadId: id }}>
    {steps.map((step, index) => <div key={index} className="flex items-start gap-2 text-sm text-body">
      <span className={step.done ? 'text-pass' : 'text-mute'}>{step.done ? '✓' : '○'}</span>{step.text}
    </div>)}
    {replies.map(message => <Message key={message.id} bot={bot} thread={thread} message={uiMessageOf(message)} live={false} seen={false} />)}
    {!replies.length && !steps.length && <span className="text-sm text-mute">{thread.progress?.waitingOn || (thread.activeWork ? 'Working…' : 'No activity recorded.')}</span>}
  </ChatFiles>
}

function ReviewReply({ thread, draft }: { thread: SourcedThread; draft: z.infer<typeof Draft> }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(draft.text)
  const send = useMutation({ retry: false, mutationFn: () => request({
    schema: z.object({ sent: z.literal(true) }), of: thread.agentId, method: 'POST',
    path: '/api/threads/' + encodeURIComponent(thread.id) + '/slack-replies',
    body: { draft: draft.id, root: draft.root, channel: draft.channel, text },
  }) })
  if (!open) return <Press className="self-start text-sm text-hue-blue" onClick={() => setOpen(true)}>Review Slack reply</Press>
  if (send.isSuccess) return <span role="status">Sent to {draft.name}</span>
  return <div className="flex flex-col gap-2">
    <span className="text-caption text-mute">Reply in {draft.name} · Original Slack thread</span>
    <Textarea aria-label="Slack reply" maxLength={3000} value={text} disabled={send.isPending} onChange={e => setText(e.target.value)} />
    {send.isError ? <span role="alert">Couldn’t confirm delivery. Check Slack before trying again.</span> :
      <div className="flex gap-3"><Button round disabled={!text.trim() || send.isPending} onClick={() => send.mutate()}>Send to {draft.name}</Button>
        <Press disabled={send.isPending} onClick={() => setOpen(false)}>Cancel</Press></div>}
  </div>
}
