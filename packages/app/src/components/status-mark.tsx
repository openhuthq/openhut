import type { IconSvgElement } from '@hugeicons/react'
import { CircleIcon, CancelCircleIcon, CheckmarkCircle02Icon, DashedLineCircleIcon, GitMergeIcon, MessageQuestionIcon, StopCircleIcon, ViewIcon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

export type Mark = 'needs' | 'working' | 'review' | 'merged' | 'done' | 'todo' | 'failed' | 'stopped' | 'unread'

const LABEL: Record<Mark, string> = { needs: 'Your turn', working: 'Working', review: 'In review', merged: 'Merged', done: 'Done', todo: 'To do', failed: 'Failed', stopped: 'Stopped', unread: 'New' }
const TONE: Record<Mark, string> = { needs: 'text-wait', working: 'text-unread', review: 'text-pass', merged: 'text-hue-violet', done: 'text-mute-2', todo: 'text-mute-2', failed: 'text-fail', stopped: 'text-mute-2', unread: 'text-unread' }
const ICON: Record<Exclude<Mark, 'unread'>, IconSvgElement> = {
  needs: MessageQuestionIcon,
  working: DashedLineCircleIcon,
  todo: CircleIcon,
  review: ViewIcon,
  merged: GitMergeIcon,
  done: CheckmarkCircle02Icon,
  failed: CancelCircleIcon,
  stopped: StopCircleIcon,
}

export function StatusMark({ mark, size = 16, label, className }: { mark: Mark | null; size?: number; label?: string; className?: string }) {
  if (!mark) return <span aria-hidden data-blank className="shrink-0" style={{ width: size, height: size }} />
  const box = cn('grid shrink-0 place-items-center', TONE[mark], mark === 'working' && 'motion-safe:animate-spin-slow', className)
  if (mark === 'unread') return <span role="img" aria-label={label ?? LABEL[mark]} title={label ?? LABEL[mark]} className={box} style={{ width: size, height: size }}><i className="block size-[7px] rounded-full bg-current" /></span>
  if (label === '') return <span aria-hidden className={box}><Icon icon={ICON[mark]} size={size} /></span>
  return <span role="img" aria-label={label ?? LABEL[mark]} title={label ?? LABEL[mark]} className={box}>
    <Icon icon={ICON[mark]} size={size} />
  </span>
}
