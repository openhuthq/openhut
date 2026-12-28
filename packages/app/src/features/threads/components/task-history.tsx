import { useState, type ReactNode } from 'react'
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
import { Button, Press } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { usePersonName } from '@/db/people'
import { useThread, type ThreadWithMessages } from '@/db/threads'
import { request } from '@/lib/api-client'
import type { SourcedThread } from '@/lib/places'
import { LiveLine } from './live'
import { ChatFiles, Message, REPLY_PARTS, uiMessageOf } from './messages'
import { LinkLine, PlanCard } from './progress-bar'

const Draft = z.object({ id: z.string(), name: z.string(), text: z.string(), channel: z.string(), root: z.string() })
const Page = z.object({ answer: z.optional(z.string()), runs: z.optional(z.array(StartedRun)), draft: z.optional(Draft) })

export function TaskHistory({ bot, thread, doing, children }: { bot: Bot; thread: ThreadWithMessages; doing?: string; children?: ReactNode }) {
  const page = useQuery({
    queryKey: ['history', thread.id, thread.updatedAt, 'summary'],
    queryFn: () => request({ schema: Page, of: bot.id, path: historyPath(thread.id) }),
  })
  const { runs, answer, progress } = taskDetail(thread, page.data)
  const draft = page.data?.draft
  const [asked] = thread.messages
  const prompt = thread.source === 'app' && asked?.role === 'user' && replyText(asked.parts).trim()
  const now = { ...thread, activeWork: thread.activeWork || !!doing }
  const line = workLine({ thread: now, step: doing, nameOf: usePersonName() })
  const open = progress?.steps.some((step) => !step.done)
  const planned = !!progress?.steps.length && (doing === 'Working' || progress.steps.some((step) => step.text === doing))
  const told = !line?.reason && !runs.length && (thread.status === 'stopped' || thread.status === 'failed')
  return <>
    {prompt && <div className="whitespace-pre-wrap text-sm text-body wrap-anywhere">{prompt}</div>}
    <PlanCard main thread={now} />
    {children}
    {page.isError && <LoadError of={page} />}
    {answer && <Md text={answer} className="text-sm" components={REPLY_PARTS} />}
    {runs.map(run => <div key={run.id} className="flex min-w-0 flex-col gap-4">
      {(runs.length > 1 || thread.source !== 'app') && <div className="flex items-center gap-2 text-sm font-medium"><CoderMark coder={run.coder} size={16} />{run.title}</div>}
      <Execution bot={bot} id={run.id} plan={progress?.steps} />
    </div>)}
    {line && (line.state === 'working' ? doing && !planned : !open && !told) && <LiveLine bot={bot} threadId={thread.id} line={line} />}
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
  const steps = executionSteps(thread)
  return <ChatFiles value={{ agentId: bot.id, threadId: id }}>
    {steps.filter((step) => !plan.some((each) => each.text === step.text)).map((step, index) => <div key={index} className="flex items-start gap-2 text-sm text-body">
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
