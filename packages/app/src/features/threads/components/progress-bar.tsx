import { useState, type ReactNode } from 'react'
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Checks, Link, PrState, Progress, ProgressState } from '@openhut/common/threads/progress.ts'
import { Button } from '@/components/ui/button'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { StatusMark } from '@/components/status-mark'
import { useThreads } from '@/features/threads/api/threads'
import { toastUndo } from '@/lib/toast'
import { cn } from '@/lib/utils'

const MARK = { needs_you: 'needs', working: 'working', in_review: 'review', done: 'done' } as const
const WORD: Record<ProgressState, string> = { needs_you: 'Needs you', working: 'Working', in_review: 'In review', done: 'Done' }
const TONE: Record<ProgressState, string> = { needs_you: 'text-[#c7880a]', working: 'text-[#2b8ae8]', in_review: 'text-[#1f9d5c]', done: 'text-[#1f9d5c]' }
const FILL: Record<ProgressState, string> = { needs_you: 'bg-[#c7880a]', working: 'bg-[#2b8ae8]', in_review: 'bg-[#1f9d5c]', done: 'bg-[#1f9d5c]' }
const PR_ICON: Record<PrState, { icon: IconSvgElement; tone: string }> = {
  open: { icon: GitPullRequestIcon, tone: 'text-hue-green' },
  merged: { icon: GitMergeIcon, tone: 'text-hue-violet' },
  closed: { icon: GitPullRequestClosedIcon, tone: 'text-fail' },
  gone: { icon: GitPullRequestClosedIcon, tone: 'text-mute' },
}
const CHECKS: Record<Exclude<Checks, null>, { word: string; tone: string }> = { passing: { word: 'Checks pass', tone: 'text-[#1f9d5c]' }, failing: { word: 'Checks fail', tone: 'text-fail' }, pending: { word: 'Checks running', tone: 'text-mute' } }
const HEAD = 'mt-2.5 mb-1 px-3.5 text-xs text-mute-2'
const HIDDEN = 'openhut.links-hidden'

// The thread's progress as a strip on top of the composer: the state and current step, opening to the plan and links.
export function ProgressBar({ threadId, queue }: { threadId: string; queue?: ReactNode }) {
  const found = useThreads().data?.find((thread) => thread.id === threadId)?.progress
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(() => hiddenOf(threadId))
  const links = found?.links.filter((link) => !hidden.includes(link.url)) ?? []
  const progress = found && (found.steps.length || links.length) ? { ...found, links } : undefined
  const save = (urls: string[]) => {
    saveHidden({ threadId, urls })
    setHidden(urls)
  }
  const hide = (link: Link) => {
    const before = hidden
    save([...hidden, link.url])
    toastUndo({ title: `Hid ${link.label}`, onUndo: () => save(before) })
  }
  if (!progress) return queue ? <div className="shrink-0 px-8 phone:px-4"><div className="mx-auto max-w-[768px] px-4 phone:px-2"><section className="-mb-px overflow-hidden rounded-t-[10px] border border-b-0 border-mid">{queue}</section></div></div> : null
  const now = progress.steps.findIndex((step) => !step.done)
  const done = progress.steps.filter((step) => step.done).length
  const current = progress.steps[now] ?? progress.steps.at(-1)
  return <div className="shrink-0 px-8 phone:px-4"><div className="mx-auto max-w-[768px] px-4 phone:px-2">
    <section aria-label="Progress" className="-mb-px overflow-hidden rounded-t-[10px] border border-b-0 border-mid bg-sidebar">
      {queue && <div className="border-b border-hair">{queue}</div>}
      <Button type="button" variant="bare" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-start gap-2.5 rounded-none px-3 text-left text-[13.5px] font-normal text-ink">
        <StatusMark mark={MARK[progress.state]} className={cn(progress.state === 'done' && TONE.done)} />
        <span className={cn('shrink-0 font-semibold', TONE[progress.state])}>{WORD[progress.state]}</span>
        <span className="min-w-0 flex-1 truncate text-mute">{current?.text ?? ''}</span>
        {!open && progress.links.length > 0 && <span className="flex shrink-0 gap-1.5 phone:hidden">{progress.links.slice(0, 3).map((link) => <Chip key={link.url} link={link} onHide={() => hide(link)} />)}</span>}
        {progress.steps.length > 0 && <>
          <span aria-hidden className="flex shrink-0 gap-[3px] phone:hidden">{progress.steps.map((step, index) => <i key={index} className={cn('block h-1 w-3.5 rounded-sm', step.done ? 'bg-[#1f9d5c]' : index === now ? FILL[progress.state] : 'bg-mid')} />)}</span>
          <span className="shrink-0 text-[13px] text-mute tabular-nums">{done} of {progress.steps.length}</span>
        </>}
        <I icon={open ? ArrowDown01Icon : ArrowUp01Icon} size={15} className="shrink-0 text-mute-2" />
      </Button>
      {open && <div className="max-h-[45dvh] overflow-y-auto border-t border-hair pb-2">
        {progress.steps.length > 0 && <><h3 className={HEAD}>Plan</h3><ul className="m-0 list-none p-0 text-[13.5px]">
          {progress.steps.map((step, index) => <Step key={index} progress={progress} text={step.text} done={step.done} now={index === now} />)}
        </ul></>}
        {progress.links.length > 0 && <><h3 className={HEAD}>Links</h3>{progress.links.map((link) => <LinkRow key={link.url} link={link} onHide={() => hide(link)} />)}</>}
      </div>}
    </section>
  </div></div>
}

function Step({ progress, text, done, now }: { progress: Progress; text: string; done: boolean; now: boolean }) {
  const mark = done ? 'done' : now ? MARK[progress.state] : 'todo'
  return <li className={cn('flex h-[34px] items-center gap-2.5 px-3.5', done ? 'text-mute' : 'text-ink', now && progress.state === 'needs_you' && 'bg-[color-mix(in_oklch,#c7880a,transparent_92%)]')}>
    <StatusMark mark={mark} still className={cn(done && 'text-[#1f9d5c]')} />
    <span className={cn('min-w-0 flex-1 truncate', done && 'line-through decoration-mute-2')}>{text}</span>
    {now && progress.waitingOn && <span className={cn('shrink-0 text-xs', TONE[progress.state])}>waiting on {progress.waitingOn}</span>}
  </li>
}

function Chip({ link, onHide }: { link: Link; onHide: () => void }) {
  return <span className="group/chip relative flex">
    <a href={link.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className="flex h-6 items-center gap-1 rounded-[7px] bg-soft pr-2 pl-1.5 text-[12.5px] text-ink no-underline tabular-nums hover:bg-mid">
      <LinkIcon link={link} size={13} />{link.label}
    </a>
    <HideLink link={link} onHide={onHide} className="absolute -top-1.5 -right-1.5 size-4 rounded-full bg-mid" />
  </span>
}

function HideLink({ link, onHide, className }: { link: Link; onHide: () => void; className: string }) {
  return <span role="button" tabIndex={0} aria-label={`Hide ${link.label}`} title="Hide this link" onClick={(event) => { event.stopPropagation(); onHide() }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onHide() } }}
    className={cn('grid cursor-pointer place-items-center text-mute opacity-0 group-hover/chip:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100 hover:text-ink pointer-coarse:opacity-100', className)}><I icon={Cancel01Icon} size={10} /></span>
}

function LinkRow({ link, onHide }: { link: Link; onHide: () => void }) {
  const repo = link.url.split('/').slice(3, 5).join('/')
  const checks = link.checks && CHECKS[link.checks]
  return <div className="group/row flex items-center pr-2 hover:bg-hover"><a href={link.url} target="_blank" rel="noreferrer" className="flex h-[38px] min-w-0 flex-1 items-center gap-2.5 pl-3.5 pr-2 text-[13.5px] text-ink no-underline">
    <LinkIcon link={link} size={15} />
    <span className="min-w-0 flex-1 truncate">{link.title ?? link.label}</span>
    <span className="shrink-0 text-[12.5px] text-mute-2 tabular-nums">{link.kind === 'pr' ? `${repo} · ${link.label}` : link.label}</span>
    {checks && <span className={cn('flex shrink-0 items-center gap-1 text-xs', checks.tone)}>{link.checks === 'passing' && <I icon={Tick02Icon} size={13} />}{checks.word}</span>}
  </a><HideLink link={link} onHide={onHide} className="size-6 rounded-md hover:bg-mid" /></div>
}

function LinkIcon({ link, size }: { link: Link; size: number }) {
  if (link.kind === 'issue') return <span className="grid shrink-0 place-items-center"><Glyph name="linear" size={size - 2} /></span>
  const pr = PR_ICON[(link.state ?? 'open') as PrState] ?? PR_ICON.open
  return <span className={cn('flex shrink-0', pr.tone)}><I icon={pr.icon} size={size} /></span>
}

function hiddenOf(threadId: string): string[] {
  try { return (JSON.parse(localStorage.getItem(HIDDEN) ?? '{}') as Record<string, string[]>)[threadId] ?? [] } catch { return [] }
}

function saveHidden({ threadId, urls }: { threadId: string; urls: string[] }) {
  try {
    const all = JSON.parse(localStorage.getItem(HIDDEN) ?? '{}') as Record<string, string[]>
    if (urls.length) all[threadId] = urls
    else delete all[threadId]
    localStorage.setItem(HIDDEN, JSON.stringify(all))
  } catch { return }
}
