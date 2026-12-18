export type KeyboardRoot = {
  style: { setProperty: (name: string, value: string) => void }
  toggleAttribute: (name: string, force: boolean) => unknown
}

export type KeyboardMove = 'opened' | 'resized' | 'closed'

export const STEADY_MS = 360

export function keyboardTracker({ root, later }: { root: KeyboardRoot; later: (run: () => void, ms: number) => unknown }): (height: number) => KeyboardMove | undefined {
  let shown = 0
  let opening = 0
  return (height) => {
    const next = Math.max(0, Math.round(height))
    if (next === shown) return undefined
    const was = shown
    shown = next
    if (!next) {
      opening++
      root.toggleAttribute('data-keyboard-steady', false)
      root.style.setProperty('--kb', '0px')
      root.toggleAttribute('data-keyboard', false)
      return 'closed'
    }
    root.style.setProperty('--kb', `${next}px`)
    if (was) return 'resized'
    root.toggleAttribute('data-keyboard', true)
    const mine = ++opening
    later(() => { if (mine === opening && shown) root.toggleAttribute('data-keyboard-steady', true) }, STEADY_MS)
    return 'opened'
  }
}
