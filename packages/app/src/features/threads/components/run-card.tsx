import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { CODER_LOOK } from '@openhut/common/agents/agent.ts'
import type { StartedRun } from '@openhut/common/threads/delegation.ts'
import { CARD_SHELL } from '@/components/chat-card'
import { CoderMark } from '@/components/coder-mark'
import { I } from '@/components/kit'
import { StatusMark } from '@/components/status-mark'
import { artifactPath, THREAD_PREFIX } from '@/config/paths'
import { useDelegations } from '@/features/threads/api/threads'
import { WORD } from '@/features/threads/components/tracked-threads'
import { usePath } from '@/lib/router'
import { cn } from '@/lib/utils'

const CARD = cn(CARD_SHELL, 'relative w-[440px] max-w-full flex-row items-center gap-3 px-3.5 py-3 text-left no-underline transition-colors hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_2.5%)] aria-current:border-hue-blue aria-current:bg-tint')

export function RunCard({ agentId, threadId, leadId, run }: { agentId: string; threadId: string; leadId: string; run: StartedRun }) {
  const live = useDelegations({ parentId: threadId, enabled: true }).data?.find((each) => each.id === run.id)
  const href = artifactPath({ agentId, threadId, artifactId: `${THREAD_PREFIX}${live?.lead ?? leadId}/${run.id}` })
  const mark = live?.state ?? 'done'
  const steps = live?.steps
  const line = [CODER_LOOK[run.coder].name, WORD[mark], steps && `${steps.done}/${steps.total}`, mark !== 'done' && steps?.now].filter(Boolean).join(' · ')
  const title = live?.title ?? run.title
  return <a href={href} aria-current={usePath() === href || undefined} aria-label={`Open ${title}: ${line}`} className={CARD}>
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised"><CoderMark coder={run.coder} size={18} /></span>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <b className="truncate text-sm font-medium">{title}</b>
      <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-mute"><StatusMark mark={mark} size={12} label="" className={cn(mark === 'done' && 'text-[#1f9d5c]')} /><span className="truncate">{line}</span></span>
    </span>
    <I icon={ArrowRight01Icon} size={16} className="shrink-0 text-mute" />
    {mark === 'working' && steps && steps.total > 0 && <span aria-hidden className="absolute bottom-0 left-0 h-0.5 w-full bg-hue-blue transition-[translate] duration-500" style={{ translate: `${(steps.done / steps.total) * 100 - 100}% 0` }} />}
  </a>
}
