import type { Bot } from '@openhut/common/bots/bot.ts'
import { runSpans, withoutAnswer } from '@openhut/common/threads/activity.ts'
import { LoadError } from '@/components/error-note'
import { useThread } from '@/db/threads'
import { CardReply } from '@/features/threads/components/card'
import { ChatFiles, Message, Unfolded, uiMessageOf, type BotMessage } from '@/features/threads/components/messages'
import { Replying } from '@/features/threads/components/reply'
import { ChatRuns } from '@/features/threads/components/run-line'
import { TaskHistory } from '@/features/threads/components/task-history'
import { Fold, useOpened } from '@/features/threads/components/work'
import { shownTitle } from '@/features/threads/thread-row'
import type { SourcedThread } from '@/lib/places'

// Its messages are only read here. An answer goes in the conversation they came from.
const NO_REPLY = { show: () => false }

// What a job did that has no answer in the chat yet. An answer has it in its own fold.
export function TaskFold({ bot, task }: { bot: Bot; task: SourcedThread }) {
  const [open = false, setOpen] = useOpened(task.id)
  return <div className="flex min-w-0 flex-col items-start gap-2 text-sm text-mute">
    <Fold open={open} onOpen={setOpen}>{task.activeWork ? 'Working on' : 'Worked on'} {shownTitle(task.title)}</Fold>
    {open && <div className="flex w-full min-w-0 flex-col gap-4 border-l border-hair pl-3.5"><TaskSteps bot={bot} task={task} /></div>}
  </div>
}

const NONE: BotMessage['parts'] = []

export function TaskSteps({ bot, task, answer = NONE }: { bot: Bot; task: SourcedThread; answer?: BotMessage['parts'] }) {
  const query = useThread({ botId: task.agentId, threadId: task.id })
  const thread = query.data
  if (!thread) return query.error ? <LoadError of={query} /> : <span role="status" className="text-sm text-mute">Loading…</span>
  // What people wrote in the app is already in the chat. A conversation from Slack or another app is only here.
  const inApp = thread.source === 'app'
  const said = inApp ? withoutAnswer({ said: thread.messages.filter(({ role }) => role === 'assistant'), answer }) : thread.messages
  const steps = said.map((message) => <Message key={message.id} bot={bot} thread={thread} message={uiMessageOf(message)} live={false} seen={false} />)
  return <ChatFiles value={{ agentId: task.agentId, threadId: task.id }}><ChatRuns value={runSpans(thread.messages)}><Unfolded value><Replying value={NO_REPLY}><CardReply value={undefined}>
    {inApp ? steps : <TaskHistory bot={bot} thread={thread}>{steps}</TaskHistory>}
  </CardReply></Replying></Unfolded></ChatRuns></ChatFiles>
}
