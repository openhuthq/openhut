import { lazyRetry } from '@/components/error-boundary'
import { Suspense } from 'react'
import type { AgentLive } from '@openhut/common/live.ts'
import { cn } from '@/lib/utils'

export type OrbState = 'solving' | 'working' | 'searching' | 'composing' | 'connecting'

export const AGENT_ORB: Record<AgentLive['state'], OrbState> = { idle: 'connecting', starting: 'connecting', thinking: 'solving', working: 'working', replying: 'composing' }

const ThinkingOrb = lazyRetry(() => import('thinking-orbs').then((module) => module.ThinkingOrb))

export function Orb({ state, size = 20, label, className }: { state: OrbState; size?: number; label?: string; className?: string }) {
  const box = { width: size, height: size }
  return <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} title={label} className={cn('inline-block shrink-0', className)} style={box}>
    <Suspense><ThinkingOrb state={state} size={size > 32 ? 64 : 20} aria-hidden style={box} /></Suspense>
  </span>
}
