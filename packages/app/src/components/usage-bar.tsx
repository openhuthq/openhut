import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const TONES = { ai: 'bg-hue-violet', cloud: 'bg-hue-teal', warn: 'bg-hue-amber' }

// Always fills as you use it up, so every bar on the page reads the same way.
export function UsageBar({ percent, tone, className }: { percent: number; tone: keyof typeof TONES; className?: string }) {
  return <span aria-hidden className={cn('block h-1.5 overflow-hidden rounded-full bg-mid', className)}>
    <span className={cn('block h-full rounded-full', percent > 0 && 'min-w-[3px]', TONES[tone])} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
  </span>
}

export function UsageMeter({ label, percent, note }: { label: string; percent?: number; note?: ReactNode }) {
  const high = percent !== undefined && percent >= 90
  return <div className="grid gap-1.5">
    <div className="flex justify-between gap-3 tabular-nums"><span>{label}</span><span className={cn('font-medium', high && 'text-warning-foreground')}>{percent === undefined ? null : `${Math.round(percent)}% used`}</span></div>
    <UsageBar percent={percent ?? 0} tone={high ? 'warn' : 'ai'} />
    {note && <span className="text-caption text-mute phone:text-[14px]/5">{note}</span>}
  </div>
}
