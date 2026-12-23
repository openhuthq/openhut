export type Role = 'send' | 'stop'

export function pressHolds({ pressed, role, changedAt, now }: { pressed: Role | undefined; role: Role; changedAt: number; now: number }): boolean {
  return pressed === role && now - changedAt >= 500
}

export function clearSent(box: { value: string; dispatchEvent: (event: Event) => boolean }) {
  box.value = ''
  box.dispatchEvent(new Event('input', { bubbles: true }))
}
