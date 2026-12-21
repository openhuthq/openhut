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

export function dismisses({ dy, height, speed }: { dy: number; height: number; speed: number }): boolean {
  return dy > Math.min(160, height * 0.25) || (speed > 0.5 && dy > 24)
}

export function forwardSwipe({ dx, width, speed }: { dx: number; width: number; speed: number }): boolean {
  return -dx > Math.min(120, width * 0.25) || (-speed > 0.5 && -dx > 24)
}

export function shouldDismissKeyboard({ dy }: { dy: number }): boolean {
  return dy > 28
}

export type Sent = { x: number; y: number; until: number }

export function echoOf({ sent, x, y, now }: { sent: Sent[]; x: number; y: number; now: number }): number {
  return sent.findIndex((each) => now <= each.until && Math.hypot(x - each.x, y - each.y) <= 12)
}

export type Drag = { x: number; y: number; lastY: number; past: number; pending: number; sideways: boolean; taken: boolean; native: boolean; stray: boolean }

export function dragFrom({ x, y }: { x: number; y: number }): Drag {
  return { x, y, lastY: y, past: 0, pending: 0, sideways: false, taken: false, native: false, stray: false }
}

export function dragMoved({ drag, x, y }: { drag: Drag; x: number; y: number }): Drag {
  const dy = Math.abs(y - drag.y)
  if (drag.sideways || Math.abs(x - drag.x) > Math.max(dy, 10)) return { ...drag, sideways: true }
  if (dy <= 10) return { ...drag, lastY: y }
  return { ...drag, lastY: y, past: drag.past + 1, pending: drag.pending + drag.lastY - y }
}

export function strays({ drag, ended }: { drag: Drag; ended: boolean }): boolean {
  if (drag.sideways || drag.native) return false
  return drag.stray || (!drag.taken && (drag.past >= 2 || (ended && drag.past > 0)))
}

export type Role = 'send' | 'stop'

export function pressHolds({ pressed, role, changedAt, now }: { pressed: Role | undefined; role: Role; changedAt: number; now: number }): boolean {
  return pressed === role && now - changedAt >= 500
}

export function swipeEnd({ shift, width }: { shift: number; width: number }): number {
  return shift < -width / 2 ? -width : 0
}

export function commitsFirst<F extends { matches: (selector: string) => boolean }>({ form, field }: { form: { contains: (other: F) => boolean; hasAttribute: (name: string) => boolean }; field: F }): boolean {
  return !form.hasAttribute('data-keeps-keyboard') && form.contains(field) && field.matches('input, textarea, [contenteditable]')
}

export function clearSent(box: { value: string; dispatchEvent: (event: Event) => boolean }) {
  box.value = ''
  box.dispatchEvent(new Event('input', { bubbles: true }))
}
