import type { Bot } from '@openhut/common/bots/bot.ts'
import { activityRuns } from '@openhut/common/threads/activity.ts'
import { WAITING } from '@openhut/common/threads/reply.ts'
import { LoadError } from '@/components/error-note'
import { Button } from '@/components/ui/button'
import { threadRoute } from '@/config/paths'
import { useThread } from '@/db/threads'
import { CardReply } from '@/features/threads/components/card'
import { ChatFiles, Message, Unfolded, uiMessageOf } from '@/features/threads/components/messages'
import { Replying } from '@/features/threads/components/reply'
import { TaskHistory } from '@/features/threads/components/task-history'
import { Fold, useOpened } from '@/features/threads/components/work'
import { shownTitle } from '@/features/threads/thread-row'
import type { SourcedThread } from '@/lib/places'

// Its messages are only read here. An answer goes in the conversation they came from.
const NO_REPLY = { show: () => false }

// What a job did opens in place, under the answer it led to.
export function TaskFold({ bot, task }: { bot: Bot; task: SourcedThread }) {
  const [open = false, setOpen] = useOpened(task.id)
  return <div className="flex min-w-0 flex-col items-start gap-2 text-sm text-mute">
    <Fold open={open} onOpen={setOpen}>{task.activeWork ? 'Working on' : 'Worked on'} {shownTitle(task.title)}</Fold>
    {open && <div className="flex w-full min-w-0 flex-col gap-4 border-l border-hair pl-3.5"><Unfolded value><Replying value={NO_REPLY}><CardReply value={undefined}><TaskSteps bot={bot} task={task} /></CardReply></Replying></Unfolded></div>}
  </div>
}

function TaskSteps({ bot, task }: { bot: Bot; task: SourcedThread }) {
  const query = useThread({ botId: task.agentId, threadId: task.id })
  const thread = query.data
  if (!thread) return query.error ? <LoadError of={query} /> : <span role="status">Loading…</span>
  const replies = activityRuns(thread.messages).length ? [] : thread.messages.filter(({ role }) => role === 'assistant')
  // What people wrote in the app is already in the chat. A conversation from Slack or another app is only here.
  const said = thread.source === 'app' ? replies : thread.messages
  const [turn] = thread.turns
  return <ChatFiles value={{ agentId: task.agentId, threadId: task.id }}>
    <TaskHistory bot={bot} thread={thread} doing={task.activeWork && !turn ? 'Working' : undefined}>
      {said.map((message) => <Message key={message.id} bot={bot} thread={thread} message={uiMessageOf(message)} live={false} seen={false} />)}
      {turn && <Message key="live" bot={bot} thread={thread} message={{ id: `pending-${turn.agentId}`, role: 'assistant', parts: [], metadata: { agentId: turn.agentId } }} live step={turn.state === 'queued' ? WAITING : undefined} seen={false} />}
    </TaskHistory>
    <Button variant="quiet" size="sm" className="self-start" href={threadRoute({ botId: task.agentId, threadId: task.id })}>Open thread</Button>
  </ChatFiles>
}
