export type Press = { x: number; y: number; at: number }

type Moving = { playState: string; effect: { getComputedTiming: () => { endTime?: number | CSSNumberish }; getKeyframes?: () => object[] } | null }

const TAP_MS = 500
const SLOP = 10

export function isTap({ down, up }: { down: Press | undefined; up: Press }): boolean {
  return !!down && up.at - down.at <= TAP_MS && Math.hypot(up.x - down.x, up.y - down.y) <= SLOP
}

export function settling<T extends Moving>(animations: readonly T[]): T[] {
  return animations.filter(({ playState, effect }) => playState === 'running' && !!effect && effect.getComputedTiming().endTime !== Infinity
    && !!effect.getKeyframes?.().some((frame) => 'transform' in frame || 'translate' in frame))
}

export function blocks({ trusted, held, type, stale, repeat }: { trusted: boolean; held: boolean; type: string; stale: boolean; repeat: boolean }): boolean {
  if (trusted && held) return true
  return (type === 'click' && stale) || repeat
}

export function opened({ before, after }: { before: number; after: number }): boolean {
  return after > before
}

export function backs({ dx, width, speed }: { dx: number; width: number; speed: number }): boolean {
  return dx > width * 0.3 || (speed > 0.5 && dx > 20)
}
