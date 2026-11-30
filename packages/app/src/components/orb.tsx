import { lazy, Suspense } from 'react'
import type { AgentLive } from '@openhut/common/live.ts'
import { cn } from '@/lib/utils'

export type OrbState = 'solving' | 'working' | 'searching' | 'composing' | 'connecting'

export const AGENT_ORB: Record<AgentLive['state'], OrbState> = { idle: 'connecting', thinking: 'solving', working: 'working', replying: 'composing' }

const ThinkingOrb = lazy(() => import('thinking-orbs').then((module) => ({ default: module.ThinkingOrb })))

export function Orb({ state, size = 20, label, className }: { state: OrbState; size?: number; label?: string; className?: string }) {
  const box = { width: size, height: size }
  return <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} title={label} className={cn('inline-block shrink-0', className)} style={box}>
    <Suspense><ThinkingOrb state={state} size={size > 32 ? 64 : 20} aria-hidden style={box} /></Suspense>
  </span>
}
