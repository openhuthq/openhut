import { CheckListIcon, GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { workLine } from '@openhut/common/threads/destination.ts'
import type { Checks, Link, PrState } from '@openhut/common/threads/progress.ts'
import { CardBody, CardHead, ChatCard, type CardTone } from '@/components/chat-card'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { StatusMark, type Mark } from '@/components/status-mark'
import { usePersonName } from '@/db/people'
import type { SourcedThread } from '@/lib/places'
import { cn } from '@/lib/utils'

const PR_ICON: Record<PrState, { icon: IconSvgElement; tone: string }> = {
  open: { icon: GitPullRequestIcon, tone: 'text-hue-green' },
  merged: { icon: GitMergeIcon, tone: 'text-hue-violet' },
  closed: { icon: GitPullRequestClosedIcon, tone: 'text-fail' },
  gone: { icon: GitPullRequestClosedIcon, tone: 'text-mute' },
}
const CHECKS: Record<Exclude<Checks, null>, { word: string; tone: string }> = { passing: { word: 'Checks pass', tone: 'text-[#1f9d5c]' }, failing: { word: 'Checks fail', tone: 'text-fail' }, pending: { word: 'Checks running', tone: 'text-mute' } }

export function PlanCard({ thread, main }: { main?: boolean; thread: SourcedThread }) {
  const nameOf = usePersonName()
  const { progress } = thread
  if (!progress?.steps.length) return null
  const line = workLine({ thread, nameOf })
  const now = progress.steps.findIndex((step) => !step.done)
  const done = progress.steps.filter((step) => step.done).length
  const count = `${done} of ${progress.steps.length}`
  const steps = <ul className="m-0 flex list-none flex-col gap-2 p-0">
    {progress.steps.map((step, index) => <Step key={index} text={step.text} mark={step.done ? 'done' : index === now && line ? line.state : 'todo'} reason={index === now && line?.state !== 'stopped' ? progress.waitingOn : null} />)}
  </ul>
  if (thread.root || thread.parentId) return steps
  return <ChatCard aria-label="Plan" render={<section />} className={cn(!main && 'ml-[38px] w-[calc(100%-38px)] phone:ml-0 phone:w-full')}>
    <CardHead icon={<I icon={CheckListIcon} size={18} />} title="Plan" tone={line ? TONE[line.state] : 'info'} status={line ? `${line.state === 'working' ? 'Working' : line.text} · ${count}` : count} />
    <CardBody>{steps}</CardBody>
  </ChatCard>
}

const TONE: Record<'needs' | 'working' | 'stopped', CardTone> = { needs: 'needs', working: 'info', stopped: 'failed' }

const DID: Record<PrState, string> = { open: 'Opened', merged: 'Merged', closed: 'Closed', gone: 'Closed' }

export function LinkLine({ link, main }: { main?: boolean; link: Link }) {
  const checks = link.state === 'open' && link.checks && CHECKS[link.checks]
  return <a href={link.url} target="_blank" rel="noreferrer" className={cn(!main && 'ml-[38px] max-w-[calc(100%-38px)]', 'group/link -mt-2 [a+&]:-mt-5 flex w-fit min-w-0 items-center gap-2.5 py-[3px] text-sm text-mute no-underline hover:text-ink phone:-mt-3 phone:[a+&]:-mt-3 phone:ml-0 phone:min-h-11 phone:max-w-full phone:items-start phone:py-2.5 pointer-coarse:min-h-11')}>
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

function Step({ text, mark, reason }: { text: string; mark: Mark; reason: string | null }) {
  return <li className={cn('flex items-start gap-2.5', mark === 'done' ? 'text-mute' : 'text-ink')}>
    <StatusMark mark={mark} size={14} className={cn('mt-0.5', mark === 'done' && 'text-pass')} />
    <span className="min-w-0 flex-1 wrap-anywhere">{text}{reason && <span className="mt-1 block text-xs text-mute">{reason}</span>}</span>
  </li>
}

function LinkIcon({ link, size }: { link: Link; size: number }) {
  if (link.kind === 'issue') return <span className="grid shrink-0 place-items-center"><Glyph name="linear" size={size - 2} /></span>
  const pr = PR_ICON[(link.state ?? 'open') as PrState] ?? PR_ICON.open
  return <span className={cn('flex shrink-0', pr.tone)}><I icon={pr.icon} size={size} /></span>
}
