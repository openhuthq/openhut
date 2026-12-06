import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type Mark = 'needs' | 'working' | 'review' | 'merged' | 'done' | 'todo' | 'failed' | 'stopped' | 'unread'

const LABEL: Record<Mark, string> = { needs: 'Your turn', working: 'Working', review: 'In review', merged: 'Merged', done: 'Done', todo: 'To do', failed: 'Failed', stopped: 'Stopped', unread: 'New' }
const TONE: Record<Mark, string> = { needs: 'text-[#c7880a]', working: 'text-[#2b8ae8]', review: 'text-[#1f9d5c]', merged: 'text-hue-violet', done: 'text-mute-2', todo: 'text-mute-2', failed: 'text-fail', stopped: 'text-mute-2', unread: 'text-[#2b8ae8]' }
const DASHED = <circle cx="12" cy="12" r="9" strokeDasharray="2.6 3.1" />
const PATHS: Record<Exclude<Mark, 'unread'>, ReactNode> = {
  needs: <><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></>,
  working: DASHED,
  todo: DASHED,
  review: <><circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M13 6h3a2 2 0 0 1 2 2v7" /><path d="M6 9v12" /></>,
  merged: <><circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M6 21V9a9 9 0 0 0 9 9" /></>,
  done: <><circle cx="12" cy="12" r="9" /><path d="m9 12 2 2 4-4" /></>,
  failed: <><circle cx="12" cy="12" r="9" /><path d="m15 9-6 6M9 9l6 6" /></>,
  stopped: <><circle cx="12" cy="12" r="9" /><path d="M9 9h6v6H9z" /></>,
}

export function StatusMark({ mark, size = 16, className }: { mark: Mark | null; size?: number; className?: string }) {
  if (!mark) return <span aria-hidden data-blank className="shrink-0" style={{ width: size, height: size }} />
  const box = cn('grid shrink-0 place-items-center', TONE[mark], mark === 'working' && 'animate-spin [animation-duration:3s]', className)
  if (mark === 'unread') return <span role="img" aria-label={LABEL[mark]} title={LABEL[mark]} className={box} style={{ width: size, height: size }}><i className="block size-[7px] rounded-full bg-current" /></span>
  return <span role="img" aria-label={LABEL[mark]} title={LABEL[mark]} className={box}>
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{PATHS[mark]}</svg>
  </span>
}
