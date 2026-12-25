import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { runSummary } from '@openhut/common/threads/run-summary.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { CoderMark } from '@/components/coder-mark'
import { I } from '@/components/ui/icon'
import { StatusMark } from '@/components/status-mark'
import { artifactPath, THREAD_PREFIX } from '@/config/paths'
import { useDelegations } from '@/db/threads'
import { cn } from '@/lib/utils'
import { usePath } from '@/lib/router'

export function RunCard({ botId, threadId, leadId, run, threadTitle }: { threadTitle?: string; botId: string; threadId: string; leadId: string; run: StartedRun }) {
  const live = useDelegations({ parentId: threadId, enabled: true }).data?.find((each) => each.id === run.id)
  const href = artifactPath({ botId, threadId, artifactId: `${THREAD_PREFIX}${live?.lead ?? leadId}/${run.id}` })
  const { coder, name, title, state, status, now, progress, label } = runSummary(run, live)
  const repeated = title === threadTitle
  return <a href={href} aria-current={usePath() === href || undefined} aria-label={`Open ${label}`}
    className={cn('flex max-w-full min-w-0 flex-col gap-2 rounded-lg text-left text-ink no-underline transition-colors hover:bg-hover aria-current:bg-soft', repeated && !progress && !now ? '-ml-2 w-fit px-2 py-1' : 'w-[440px] bg-card px-4 py-3 ring-1 ring-hair ring-inset')}>
    <span className="flex items-center gap-2 text-caption font-medium text-body">
      <CoderMark coder={coder} size={16} />{name}
      <span className="ml-auto flex items-center gap-1.5 text-xs text-mute">
        {state && <StatusMark mark={state} label="" size={13} className={state === 'done' ? 'text-pass' : undefined} />}
        {status}
        <I icon={ArrowRight01Icon} size={14} />
      </span>
    </span>
    {!repeated && <span className="text-[15px]/5 font-medium text-pretty [overflow-wrap:anywhere]">{title}</span>}
    {(now || progress) && <span className="flex items-baseline gap-3 text-caption text-mute">
      {now && <span className="min-w-0 [overflow-wrap:anywhere]">{now}</span>}
      {progress && <span className="ml-auto shrink-0 text-xs tabular-nums">{progress.label}</span>}
    </span>}
    {progress && <span aria-hidden className="h-1 overflow-hidden rounded-full bg-ink/10">
      <span className="block h-full rounded-full bg-unread motion-safe:transition-[width]" style={{ width: `${progress.percent}%` }} />
    </span>}
  </a>
}
