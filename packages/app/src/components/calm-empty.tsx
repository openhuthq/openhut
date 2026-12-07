import type { ReactNode } from 'react'
import { StatusMark } from '@/components/status-mark'
import { cn } from '@/lib/utils'

const BARS = [['w-2/5', 'w-3/4'], ['w-1/3', 'w-3/5'], ['w-1/2', 'w-2/3']]

export function CalmEmpty({ title, line, faces = [], action, className }: { title: string; line: ReactNode; faces?: ReactNode[]; action?: ReactNode; className?: string }) {
  return <div data-slot="empty-state" className={cn('mx-auto flex w-full max-w-[400px] flex-col items-center px-6 pb-10 text-center transition-opacity duration-150 starting:opacity-0', className)}>
    <div aria-hidden className="mb-8 flex w-full flex-col gap-2 [mask-image:linear-gradient(to_bottom,black_25%,transparent_95%)]">
      {BARS.map((bars, index) => <div key={index} className="flex h-[52px] items-center gap-3 rounded-xl border-[0.5px] border-hair bg-card px-3.5 shadow-[0_1px_2px_oklch(0%_0_0/.04)]">
        {faces[index] ?? <i className="block size-[26px] shrink-0 rounded-full bg-[color-mix(in_oklch,var(--ink)_10%,transparent)]" />}
        <span className="flex flex-1 flex-col gap-2">
          <i className={cn('block h-[7px] rounded-full bg-[color-mix(in_oklch,var(--ink)_16%,transparent)]', bars[0])} />
          <i className={cn('block h-[7px] rounded-full bg-[color-mix(in_oklch,var(--ink)_8%,transparent)]', bars[1])} />
        </span>
        <StatusMark mark="done" size={16} />
      </div>)}
    </div>
    <h2 className="m-0 text-[15px]/[20px] font-medium text-ink">{title}</h2>
    <p className="m-0 mt-2 max-w-[360px] text-[14px]/[20px] text-balance text-mute">{line}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
}
