import { lazyView } from '@/components/error-boundary'
import { Spinner } from '@/components/ui/spinner'

const ThinkingOrb = lazyView(() => import('thinking-orbs').then((module) => module.ThinkingOrb), { failed: <Spinner /> })

const BOX = { width: 22, height: 22 }

export function Orb({ label }: { label: string }) {
  return <span role="img" aria-label={label} title={label} className="inline-block shrink-0" style={BOX}>
    <ThinkingOrb state="solving" size={20} aria-hidden style={BOX} />
  </span>
}
