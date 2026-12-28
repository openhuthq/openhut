import { Button } from '@/components/ui/button'
import { threadRoute } from '@/config/paths'
import { shownTitle } from '@/features/threads/thread-row'

export function Details({ task }: { task: { id: string; agentId: string; title: string } }) {
  return <Button variant="quiet" href={threadRoute({ botId: task.agentId, threadId: task.id })} aria-label={`Details: ${shownTitle(task.title)}`} className="min-h-6 shrink-0 phone:min-h-11 pointer-coarse:min-h-11">Details</Button>
}
