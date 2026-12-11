import { Loading03Icon, Moon02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'
import { cn } from '@/lib/utils'

export function LoadingState({ icon, line, sub, asleep, failed, onRetry, screen }: { icon: IconSvgElement; line: string; sub?: string; asleep?: boolean; failed?: boolean; onRetry?: () => void; screen?: boolean }) {
  return <div role={failed ? 'alert' : 'status'} className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-6 text-center">
    <span className={cn('relative mb-2.5 grid place-items-center', failed ? 'text-fail' : screen ? 'text-white' : 'text-ink')}>
      <I icon={icon} size={48} />
      {asleep && !failed && <span className={cn('absolute -right-3 -bottom-2 grid size-8 place-items-center rounded-full border-[3px] bg-[#2a3550] text-[#b9cbff]', screen ? 'border-[#0b0d10]' : 'border-card')}><I icon={Moon02Icon} size={16} /></span>}
    </span>
    <p className={cn('m-0 flex items-center gap-2 text-[15px] font-medium', screen ? 'text-white' : 'text-ink')}>
      {!failed && <I icon={Loading03Icon} size={18} className="keep-motion animate-spin" />}
      {line}
    </p>
    {sub && <p className={cn('m-0 max-w-[34ch] text-[13px]', screen ? 'text-white/70' : 'text-body')}>{sub}</p>}
    {failed && onRetry && <Button type="button" size="sm" variant="secondary" className={cn('mt-3', screen && 'bg-white/10 text-white hover:bg-white/15')} onClick={onRetry}>Try again</Button>}
  </div>
}
