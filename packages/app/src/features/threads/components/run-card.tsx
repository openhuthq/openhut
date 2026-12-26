import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { runSummary } from '@openhut/common/threads/run-summary.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { CoderMark } from '@/components/coder-mark'
import { I } from '@/components/ui/icon'
import { StatusMark } from '@/components/status-mark'
import { threadRoute } from '@/config/paths'
import { useDelegations } from '@/db/threads'

export function RunCard({ botId, threadId, run }: { botId: string; threadId: string; run: StartedRun }) {
  const live = useDelegations({ parentId: threadId, enabled: true }).data?.find((each) => each.id === run.id)
  const href = threadRoute({ botId: live?.lead ?? botId, threadId: run.id })
  const { coder, name, title, state, status, now, progress, label } = runSummary(run, live)
  return <a href={href} aria-label={`Open ${label}`} className="flex min-h-11 min-w-0 items-center gap-2 border-t border-hair py-2 text-caption text-mute no-underline hover:text-ink">
    <CoderMark coder={coder} size={18} />
    <span className="min-w-0 flex-1">
      <span className="font-medium text-ink">{name}</span>
      {title && <span className="wrap-anywhere"> · {title}</span>}
      {now && <span className="mt-1 block wrap-anywhere">{now}</span>}
    </span>
    {progress && <span className="tabular-nums">{progress.label}</span>}
    {state && <StatusMark mark={state === 'blocked' ? 'stopped' : state} label="" size={13} className={state === 'done' ? 'text-pass' : undefined} />}
    {status}
    <I icon={ArrowRight01Icon} size={15} className="shrink-0" />
  </a>
}
