import { useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { StartedRun } from '@openhut/common/threads/delegation.ts'
import { activityRuns, historyPath, taskDetail } from '@openhut/common/threads/activity.ts'
import { workLine } from '@openhut/common/threads/destination.ts'
import { replyList } from '@openhut/common/threads/list.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { LoadError } from '@/components/error-note'
import { Md } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useBots } from '@/db/bots'
import { usePersonName } from '@/db/people'
import type { ThreadWithMessages } from '@/db/threads'
import { shownTitle } from '@/features/threads/thread-row'
import { Feedback } from '@/components/feedback'
import { request, RequestError } from '@/lib/api-client'
import type { SourcedThread } from '@/lib/places'
import { LiveLine } from './live'
import { REPLY_PARTS, USER_EXTENSIONS, USER_PARTS } from './messages'
import { useRuns } from './run-line'
import { WorkList } from './work-list'
import { Addressed, withMentions } from '../members'
import { LinkLine, PlanCard } from './progress-bar'

const Draft = z.object({ id: z.string(), name: z.string(), text: z.string(), channel: z.string(), root: z.string() })
const Page = z.object({ answer: z.optional(z.string()), runs: z.optional(z.array(StartedRun)), draft: z.optional(Draft) })

export function TaskHistory({ bot, thread, doing, children }: { bot: Bot; thread: ThreadWithMessages; doing?: string; children?: ReactNode }) {
  const page = useQuery({
    queryKey: ['history', thread.id, thread.updatedAt, 'summary'],
    queryFn: () => request({ schema: Page, of: bot.id, path: historyPath(thread.id) }),
  })
  const { runs: all, answer, progress } = taskDetail(thread, page.data)
  // The replies of a job from Slack, a webhook or a routine are here too, and each already has the row of its runs.
  const drawn = children && thread.source !== 'app' ? activityRuns(thread.messages).map(({ id }) => id) : []
  const runs = useRuns({ botId: bot.id, runs: all })
  const draft = page.data?.draft
  const [asked] = thread.messages
  const bots = useBots().data ?? []
  const prompt = thread.source === 'app' && asked?.role === 'user' && replyText(asked.parts).trim()
  const now = { ...thread, activeWork: thread.activeWork || !!doing }
  const line = workLine({ thread: now, step: doing, nameOf: usePersonName() })
  const open = progress?.steps.some((step) => !step.done)
  const planned = !!progress?.steps.length && (doing === 'Working' || progress.steps.some((step) => step.text === doing))
  const shown = !!thread.activeTurn || planned || runs.some(({ going }) => going)
  const told = !line?.reason && !all.length && (thread.status === 'stopped' || thread.status === 'failed')
  const live = line && (line.state === 'working' ? doing && !shown : !open && !told) && <LiveLine bot={bot} threadId={thread.id} line={line} />
  return <>
    {prompt && prompt !== shownTitle(thread.title) && <div className="text-sm text-body wrap-anywhere"><Md text={withMentions({ text: prompt, bots, mentions: z.safeParse(Addressed, asked.metadata).data?.mentions })} className="said" extensions={USER_EXTENSIONS} components={USER_PARTS} /></div>}
    <PlanCard main thread={now} />
    {children}
    {page.isError && <LoadError of={page} />}
    {answer && <Md text={answer} className="text-sm" components={REPLY_PARTS} />}
    {runs.some(({ isPending }) => isPending) ? <span role="status" className="text-sm text-mute">Loading activity…</span> : replyList({ flow: [], runs: runs.filter(({ id }) => !drawn.includes(id)) }).map((lines) => Array.isArray(lines) && <WorkList key={thread.id} reply={thread.id} bot={bot} lines={lines} runs={runs} />)}
    {live}
    {progress?.links.map(link => <LinkLine main key={link.url} link={link} />)}
    {draft && <ReviewReply key={draft.id} thread={thread} draft={draft} />}
    {thread.source === 'slack' && thread.continueUrl && <a className="self-start text-caption text-hue-blue" href={thread.continueUrl} target="_blank" rel="noreferrer">Open in Slack</a>}
  </>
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
