import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { StartedRun } from '@openhut/common/threads/delegation.ts'
import { executionSteps, historyPath, taskDetail } from '@openhut/common/threads/activity.ts'
import { CoderMark } from '@/components/coder-mark'
import { LoadError } from '@/components/error-note'
import { Md } from '@/components/markdown'
import { Button, Press } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useThread, type ThreadWithMessages } from '@/db/threads'
import { request } from '@/lib/api-client'
import type { SourcedThread } from '@/lib/places'
import { WorkingFace } from './live'
import { ChatFiles, Message, uiMessageOf } from './messages'
import { LinkLine, PlanCard } from './progress-bar'

const Draft = z.object({ id: z.string(), name: z.string(), text: z.string(), channel: z.string(), root: z.string() })
const Page = z.object({ answer: z.optional(z.string()), runs: z.optional(z.array(StartedRun)), draft: z.optional(Draft) })

export function TaskHistory({ bot, thread, doing }: { bot: Bot; thread: ThreadWithMessages; doing?: string }) {
  const page = useQuery({
    queryKey: ['history', thread.id, thread.updatedAt, 'summary'],
    queryFn: () => request({ schema: Page, of: bot.id, path: historyPath(thread.id) }),
  })
  const { runs, request: prompt, answer, progress } = taskDetail(thread, page.data)
  const draft = page.data?.draft
  return <>
    {prompt && <div className="whitespace-pre-wrap text-sm text-body wrap-anywhere">{prompt}</div>}
    {progress && <PlanCard main progress={progress} />}
    {progress?.waitingOn && !progress.steps.some(step => !step.done) && <p className="text-sm text-body">{progress.waitingOn}</p>}
    {progress?.links.map(link => <LinkLine main key={link.url} link={link} />)}
    {doing && <div role="status" className="flex items-center gap-2 text-sm text-body"><WorkingFace bot={bot} />{doing}</div>}
    {page.isError && <LoadError of={page} />}
    {answer && <Md text={answer} />}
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
