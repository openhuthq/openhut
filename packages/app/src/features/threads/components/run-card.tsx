import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { CODER_LOOK } from '@openhut/common/bots/bot.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { CoderMark } from '@/components/coder-mark'
import { I } from '@/components/ui/icon'
import { StatusMark } from '@/components/status-mark'
import { artifactPath, THREAD_PREFIX } from '@/config/paths'
import { useDelegations } from '@/db/threads'
import { usePath } from '@/lib/router'
import { cn } from '@/lib/utils'

const WORD = { needs: 'Needs you', working: 'Working', review: 'In review', done: 'Done' }

const CARD = cn('flex min-w-0 flex-col overflow-hidden rounded-lg border border-hair bg-card text-ink relative w-[440px] max-w-full flex-row items-center gap-3 px-3.5 py-3 text-left no-underline transition-colors hover:border-ink/20 aria-current:border-ink/20')

export function RunCard({ botId, threadId, leadId, run }: { botId: string; threadId: string; leadId: string; run: StartedRun }) {
  const live = useDelegations({ parentId: threadId, enabled: true }).data?.find((each) => each.id === run.id)
  const href = artifactPath({ botId, threadId, artifactId: `${THREAD_PREFIX}${live?.lead ?? leadId}/${run.id}` })
  const mark = live?.state ?? 'done'
  const steps = live?.steps
  const line = [CODER_LOOK[run.coder].name, WORD[mark], steps && `${steps.done}/${steps.total}`, mark !== 'done' && steps?.now].filter(Boolean).join(' · ')
  const title = live?.title ?? run.title
  return <a href={href} aria-current={usePath() === href || undefined} aria-label={`Open ${title}: ${line}`} className={CARD}>
    <CoderMark coder={run.coder} size={18} />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <b className="truncate text-sm font-medium">{title}</b>
      <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-mute"><StatusMark mark={mark} size={12} label="" className={cn(mark === 'done' && 'text-[#1f9d5c]')} /><span className="min-w-0 text-pretty">{line}</span></span>
    </span>
    <I icon={ArrowRight01Icon} size={16} className="shrink-0 text-mute" />
  </a>
}
