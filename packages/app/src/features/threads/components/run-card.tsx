import { CODER_LOOK } from '@openhut/common/bots/bot.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { workLine } from '@openhut/common/threads/destination.ts'
import { CardHead, ChatCard } from '@/components/chat-card'
import { CoderMark } from '@/components/coder-mark'
import { threadRoute } from '@/config/paths'
import { usePersonName } from '@/db/people'
import { useThread } from '@/db/threads'
import { shownTitle } from '@/features/threads/thread-row'

const TONE = { needs: 'needs', working: 'info', stopped: 'failed' } as const

export function RunCard({ botId, run }: { botId: string; run: StartedRun }) {
  const nameOf = usePersonName()
  const thread = useThread({ botId, threadId: run.id }).data
  const line = thread && workLine({ thread, nameOf })
  const steps = thread?.progress?.steps ?? []
  const count = line && steps.length > 0 && `${steps.filter((step) => step.done).length} of ${steps.length}`
  const state = line?.state === 'working' ? 'Working' : line?.text ?? (thread && 'Done')
  const tone = line ? TONE[line.state] : thread && 'done'
  const title = shownTitle(thread?.title || run.title)
  return <ChatCard className="no-underline transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_2.5%)]" render={<a href={threadRoute({ botId, threadId: run.id })} aria-label={`Open ${title}`} />}>
    <CardHead icon={<CoderMark coder={run.coder} size={18} />} title={title} tone={tone} status={[CODER_LOOK[run.coder].name, state, count].filter(Boolean).join(' · ')} opens />
  </ChatCard>
}
