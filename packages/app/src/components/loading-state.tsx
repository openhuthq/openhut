import { Loading03Icon, Moon02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

export function LoadingState({ icon, line, sub, asleep, failed, onRetry, screen }: { icon: IconSvgElement; line: string; sub?: string; asleep?: boolean; failed?: boolean; onRetry?: () => void; screen?: boolean }) {
  return <div role={failed ? 'alert' : 'status'} className="absolute inset-0 flex flex-col items-center justify-center-safe gap-1.5 overflow-y-auto p-6 text-center wrap-anywhere">
    <span className={cn('relative mb-2.5 grid place-items-center', failed ? 'text-fail' : screen ? 'text-white' : 'text-ink')}>
      <I icon={icon} size={48} />
      {asleep && !failed && <span className={cn('absolute -right-3 -bottom-2 grid size-8 place-items-center rounded-full border-[3px] bg-[#2a3550] text-[#b9cbff]', screen ? 'border-[#0b0d10]' : 'border-card')}><I icon={Moon02Icon} size={16} /></span>}
    </span>
    <p className={cn('m-0 flex max-w-full items-center justify-center gap-2 text-base font-medium', screen ? 'text-white' : 'text-ink')}>
      {!failed && <I icon={Loading03Icon} size={16} className="animate-spin" />}
      {line}
    </p>
    {sub && <p className={cn('m-0 max-w-[34ch] text-caption', screen ? 'text-white/70' : 'text-body')}>{sub}</p>}
    {failed && onRetry && <Button size="sm" variant="secondary" data-theme={screen ? 'dark' : undefined} className="mt-3" onClick={onRetry}>Try again</Button>}
  </div>
}
