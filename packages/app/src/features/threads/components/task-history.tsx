import { useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { StartedRun } from '@openhut/common/threads/delegation.ts'
import { executionSteps, historyPath, taskDetail } from '@openhut/common/threads/activity.ts'
import { workLine } from '@openhut/common/threads/destination.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { CoderMark } from '@/components/coder-mark'
import { LoadError } from '@/components/error-note'
import { Md } from '@/components/markdown'
import { StatusMark } from '@/components/status-mark'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useBots } from '@/db/bots'
import { usePersonName } from '@/db/people'
import { useThread, type ThreadWithMessages } from '@/db/threads'
import { shownTitle } from '@/features/threads/thread-row'
import { Feedback } from '@/components/feedback'
import { request, RequestError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import type { SourcedThread } from '@/lib/places'
import { LiveLine } from './live'
import { ChatFiles, LineSlot, Message, REPLY_PARTS, uiMessageOf, USER_EXTENSIONS, USER_PARTS } from './messages'
import { Addressed, withMentions } from '../members'
import { LinkLine, PlanCard } from './progress-bar'

const Draft = z.object({ id: z.string(), name: z.string(), text: z.string(), channel: z.string(), root: z.string() })
const Page = z.object({ answer: z.optional(z.string()), runs: z.optional(z.array(StartedRun)), draft: z.optional(Draft) })

export function TaskHistory({ bot, thread, doing, children }: { bot: Bot; thread: ThreadWithMessages; doing?: string; children?: ReactNode }) {
  const slot = useContext(LineSlot)
  const page = useQuery({
    queryKey: ['history', thread.id, thread.updatedAt, 'summary'],
    queryFn: () => request({ schema: Page, of: bot.id, path: historyPath(thread.id) }),
  })
  const { runs, answer, progress } = taskDetail(thread, page.data)
  const draft = page.data?.draft
  const [asked] = thread.messages
  const bots = useBots().data ?? []
  const prompt = thread.source === 'app' && asked?.role === 'user' && replyText(asked.parts).trim()
  const now = { ...thread, activeWork: thread.activeWork || !!doing }
  const line = workLine({ thread: now, step: doing, nameOf: usePersonName() })
  const open = progress?.steps.some((step) => !step.done)
  const planned = !!progress?.steps.length && (doing === 'Working' || progress.steps.some((step) => step.text === doing))
  const latest = useThread({ botId: bot.id, threadId: runs.at(-1)?.id ?? thread.id }).data
  const shown = !!thread.activeTurn || planned || latest?.messages.some(({ metadata }) => (metadata as { working?: unknown } | undefined)?.working === true)
  const told = !line?.reason && !runs.length && (thread.status === 'stopped' || thread.status === 'failed')
  const live = line && (line.state === 'working' ? doing && !shown : !open && !told) && <LiveLine bot={bot} threadId={thread.id} line={line} />
  return <>
    {prompt && prompt !== shownTitle(thread.title) && <div className="text-sm text-body wrap-anywhere"><Md text={withMentions({ text: prompt, bots, mentions: z.safeParse(Addressed, asked.metadata).data?.mentions })} className="said" extensions={USER_EXTENSIONS} components={USER_PARTS} /></div>}
    <PlanCard main thread={now} />
    {children}
    {page.isError && <LoadError of={page} />}
    {answer && <Md text={answer} className="text-sm" components={REPLY_PARTS} />}
    {runs.map(run => <div key={run.id} className="flex min-w-0 flex-col gap-4">
      {(runs.length > 1 || thread.source !== 'app') && <div className="flex items-center gap-2 text-sm font-medium"><CoderMark coder={run.coder} size={16} />{run.title}</div>}
      <LineSlot value={runs.length > 1 ? null : slot}><Execution bot={bot} id={run.id} plan={progress?.steps} /></LineSlot>
    </div>)}
    {slot ? createPortal(live, slot) : live}
    {progress?.links.map(link => <LinkLine main key={link.url} link={link} />)}
    {draft && <ReviewReply key={draft.id} thread={thread} draft={draft} />}
    {thread.source === 'slack' && thread.continueUrl && <a className="self-start text-caption text-hue-blue" href={thread.continueUrl} target="_blank" rel="noreferrer">Open in Slack</a>}
  </>
}

function Execution({ bot, id, plan = [] }: { bot: Bot; id: string; plan?: { text: string }[] }) {
  const query = useThread({ botId: bot.id, threadId: id })
  const thread = query.data
  if (!thread) return query.error ? <LoadError of={query} /> : <span role="status" className="text-sm text-mute">Loading activity…</span>
  const replies = thread.messages.filter(message => message.role === 'assistant')
  const steps = executionSteps(thread).filter((step) => !plan.some((each) => each.text === step.text))
  return <ChatFiles value={{ agentId: bot.id, threadId: id }}>
    {steps.length > 0 && <div className="flex flex-col gap-1.5">{steps.map((step, index) => <div key={index} className="flex items-start gap-2.5 text-sm text-body">
      <span className="grid h-[1lh] w-[22px] shrink-0 place-items-center"><StatusMark mark={step.done ? 'done' : 'todo'} size={14} className={cn(step.done && 'text-pass')} /></span><span className="min-w-0 wrap-anywhere">{step.text}</span>
    </div>)}</div>}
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
  const refused = send.error instanceof RequestError && send.error.status < 500 && `Not sent. ${send.error.message}`
  if (!open) return <Button variant="secondary" size="sm" className="self-start" onClick={() => setOpen(true)}>Review Slack reply</Button>
  if (send.isSuccess) return <span role="status" className="text-sm text-mute">Sent to {draft.name}</span>
  return <div className="flex flex-col gap-2">
    <span className="text-caption text-mute">Reply in {draft.name} · Original Slack thread</span>
    <Textarea aria-label="Slack reply" maxLength={3000} value={text} disabled={send.isPending} onChange={e => setText(e.target.value)} />
    <Feedback error={send.error} message={refused || 'Couldn’t confirm it was sent. Check Slack before you send it again.'} />
    <div className="flex gap-2"><Button size="sm" disabled={!text.trim() || send.isPending} onClick={() => send.mutate()}>{send.isPending ? 'Sending…' : `Send to ${draft.name}`}</Button>
      <Button size="sm" variant="ghost" disabled={send.isPending} onClick={() => setOpen(false)}>Cancel</Button></div>
  </div>
}
