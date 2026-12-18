import { GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Checks, Link, PrState, Progress, ProgressState } from '@openhut/common/threads/progress.ts'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { StatusMark } from '@/components/status-mark'
import { useThreads } from '@/features/threads/api/threads'
import { cn } from '@/lib/utils'

const MARK = { needs_you: 'needs', working: 'working', in_review: 'review', done: 'done' } as const
const WORD: Record<ProgressState, string> = { needs_you: 'Needs you', working: 'Working', in_review: 'In review', done: 'Done' }
const PR_ICON: Record<PrState, { icon: IconSvgElement; tone: string }> = {
  open: { icon: GitPullRequestIcon, tone: 'text-hue-green' },
  merged: { icon: GitMergeIcon, tone: 'text-hue-violet' },
  closed: { icon: GitPullRequestClosedIcon, tone: 'text-fail' },
  gone: { icon: GitPullRequestClosedIcon, tone: 'text-mute' },
}
const CHECKS: Record<Exclude<Checks, null>, { word: string; tone: string }> = { passing: { word: 'Checks pass', tone: 'text-[#1f9d5c]' }, failing: { word: 'Checks fail', tone: 'text-fail' }, pending: { word: 'Checks running', tone: 'text-mute' } }

export function PlanCard({ threadId }: { threadId: string }) {
  const progress = useThreads().data?.find((thread) => thread.id === threadId)?.progress
  if (!progress?.steps.length) return null
  const now = progress.steps.findIndex((step) => !step.done)
  const done = progress.steps.filter((step) => step.done).length
  return <section aria-label="Plan" className="ml-[38px] w-[calc(100%-38px)] max-w-[560px] phone:ml-0 phone:w-full overflow-hidden rounded-lg border border-hair bg-card py-1">
    <header className="flex h-9 items-center gap-2 px-3.5 text-[13px]">
      <span className="font-medium text-ink">Plan</span>
      {(progress.state !== 'done' || done === progress.steps.length) && <span className="text-mute-2">{WORD[progress.state]}</span>}
      <span className="ml-auto text-xs text-mute-2 tabular-nums">{done} of {progress.steps.length}</span>
    </header>
    <ul className="m-0 list-none p-0 text-[13.5px]">
      {progress.steps.map((step, index) => <Step key={index} progress={progress} text={step.text} done={step.done} now={index === now} />)}
    </ul>
  </section>
}

const DID: Record<PrState, string> = { open: 'Opened', merged: 'Merged', closed: 'Closed', gone: 'Closed' }

export function LinkLine({ link }: { link: Link }) {
  const checks = link.state === 'open' && link.checks && CHECKS[link.checks]
  return <a href={link.url} target="_blank" rel="noreferrer" className="group/link -mt-5 ml-[38px] flex w-fit max-w-[calc(100%-38px)] min-w-0 items-center gap-2.5 py-[3px] text-sm text-mute no-underline hover:text-ink phone:-mt-3 phone:ml-0 phone:min-h-11 phone:max-w-full phone:items-start phone:py-2.5 pointer-coarse:min-h-11">
    <span className="flex size-[22px] shrink-0 items-center justify-center"><LinkIcon link={link} size={14} /></span>
    <span className="flex min-w-0 flex-1 items-center gap-2 phone:flex-col phone:items-start phone:gap-1">
      <span className="min-w-0 wrap-anywhere">
        {link.kind === 'pr' ? DID[(link.state ?? 'open') as PrState] ?? 'Opened' : 'Issue'}{' '}
        <span className="text-body group-hover/link:text-ink">{link.title ?? link.label}</span>
      </span>
      {checks && <span className={cn('flex shrink-0 items-center gap-1 text-xs', checks.tone)}>{link.checks === 'passing' && <I icon={Tick02Icon} size={12} />}{checks.word}</span>}
    </span>
    <span aria-hidden className="shrink-0 text-mute-2">↗</span>
  </a>
}

function Step({ progress, text, done, now }: { progress: Progress; text: string; done: boolean; now: boolean }) {
  const mark = done ? 'done' : now ? MARK[progress.state] : 'todo'
  return <li className={cn('flex min-h-8 items-center gap-2.5 px-3.5 py-1', done ? 'text-mute' : 'text-ink')}>
    <StatusMark mark={mark} still size={14} />
    <span className="min-w-0 flex-1 wrap-anywhere">{text}{now && progress.waitingOn && <span className="mt-1 block text-xs text-mute">Waiting on {progress.waitingOn}</span>}</span>
  </li>
}

function LinkIcon({ link, size }: { link: Link; size: number }) {
  if (link.kind === 'issue') return <span className="grid shrink-0 place-items-center"><Glyph name="linear" size={size - 2} /></span>
  const pr = PR_ICON[(link.state ?? 'open') as PrState] ?? PR_ICON.open
  return <span className={cn('flex shrink-0', pr.tone)}><I icon={pr.icon} size={size} /></span>
}
