import { Loading03Icon, Moon02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'
import { cn } from '@/lib/utils'

export function LoadingState({ icon, line, sub, asleep, failed, onRetry, screen }: { icon: IconSvgElement; line: string; sub?: string; asleep?: boolean; failed?: boolean; onRetry?: () => void; screen?: boolean }) {
  return <div role={failed ? 'alert' : 'status'} className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-6 text-center">
    <span className={cn('relative mb-3.5 grid size-[88px] place-items-center rounded-3xl', failed ? 'bg-fail/15 text-fail' : screen ? 'bg-white/[.07] text-white' : 'bg-tint text-ink')}>
      <I icon={icon} size={48} />
      {asleep && !failed && <span className={cn('absolute -right-1.5 -bottom-1.5 grid size-8 place-items-center rounded-full border-[3px] bg-[#2a3550] text-[#b9cbff]', screen ? 'border-[#0b0d10]' : 'border-card')}><I icon={Moon02Icon} size={16} /></span>}
    </span>
    <p className={cn('m-0 flex items-center gap-2 text-[15px] font-medium', screen ? 'text-white' : 'text-ink')}>
      {!failed && <I icon={Loading03Icon} size={18} className="animate-spin" />}
      {line}
    </p>
    {sub && <p className={cn('m-0 max-w-[34ch] text-[13px]', screen ? 'text-white/70' : 'text-body')}>{sub}</p>}
    {failed && onRetry && <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={onRetry}>Try again</Button>}
  </div>
}
