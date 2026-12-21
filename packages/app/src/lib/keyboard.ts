export type KeyboardRoot = {
  style: { setProperty: (name: string, value: string) => void }
  toggleAttribute: (name: string, force: boolean) => unknown
}

export type KeyboardMove = 'opened' | 'resized' | 'closed'

export function keyboardTracker(root: KeyboardRoot): (height: number) => KeyboardMove | undefined {
  let shown = 0
  return (height) => {
    const next = Math.max(0, Math.round(height))
    if (next === shown) return undefined
    const was = shown
    shown = next
    if (!next) {
      root.style.setProperty('--kb', '0px')
      root.toggleAttribute('data-keyboard', false)
      return 'closed'
    }
    root.style.setProperty('--kb', `${next}px`)
    if (was) return 'resized'
    root.toggleAttribute('data-keyboard', true)
    return 'opened'
  }
}
