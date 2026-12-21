import type { ReactNode } from 'react'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { BrandName } from '@/config/brand-icons'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { askLine } from '@/lib/asks'
import { cn } from '@/lib/utils'

export function PhoneConnectionRow({ ask, brand, name, detail, action, compact }: { ask: Ask; brand: BrandName; name: string; detail?: ReactNode; action?: ReactNode; compact: boolean }) {
  const full = !!action && (brand === 'github' || !!ask.input.token)
  const reason = askLine(ask)
  return <div data-ask={ask.id} className={cn('grid min-w-0 grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 text-caption wrap-anywhere [&+&]:border-t [&+&]:border-hair', compact ? 'py-1.5' : 'px-2 py-2')}>
    <Glyph name={brand} size={20} />
    <span className={cn('text-sm font-medium text-ink', full && 'col-span-2')}>{name}{typeof ask.input.agent === 'string' && <span className="text-mute"> for {ask.input.agent}</span>}</span>
    {ask.status === 'done' && <span className="inline-flex items-center gap-1 text-ink"><I icon={CheckmarkCircle02Icon} size={16} className="text-hue-green" />Connected</span>}
    {ask.status === 'declined' && <span className="text-mute">Not now</span>}
    {ask.status === 'expired' && <span className="text-mute">Expired</span>}
    {!full && action}
    {detail && <span className="col-span-2 col-start-2 text-ink">{detail}</span>}
    {reason && <span className="col-span-2 col-start-2 text-mute">{reason}</span>}
    {full && <div className="col-span-full mt-1 grid">{action}</div>}
  </div>
}
