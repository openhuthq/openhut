import { lazyView } from '@/components/error-boundary'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

type OrbState = 'solving' | 'working' | 'searching' | 'composing' | 'connecting'

const ThinkingOrb = lazyView(() => import('thinking-orbs').then((module) => module.ThinkingOrb), { failed: <Spinner /> })

export function Orb({ state, size = 20, label, className }: { state: OrbState; size?: number; label?: string; className?: string }) {
  const box = { width: size, height: size }
  return <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} title={label} className={cn('inline-block shrink-0', className)} style={box}>
    <ThinkingOrb state={state} size={size > 32 ? 64 : 20} aria-hidden style={box} />
  </span>
}
