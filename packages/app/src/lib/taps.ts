export type Press = { x: number; y: number; at: number }

export function isTap({ down, up }: { down: Press; up: Press }): boolean {
  return up.at - down.at <= 500 && Math.hypot(up.x - down.x, up.y - down.y) <= 10
}

export function pressedTogether<T extends { contains: (other: T) => boolean }>({ down, up }: { down: T | null; up: T | null }): boolean {
  return !!down && !!up && (down === up || up.contains(down))
}

export function backs({ dx, width, speed }: { dx: number; width: number; speed: number }): boolean {
  return dx > width * 0.3 || (speed > 0.5 && dx > 20)
}

export type Sent = { x: number; y: number; until: number }

export function echoOf({ sent, x, y, now }: { sent: Sent[]; x: number; y: number; now: number }): number {
  return sent.findIndex((each) => now <= each.until && Math.hypot(x - each.x, y - each.y) <= 12)
}
