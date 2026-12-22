const FIELD = 'input, textarea, select, [contenteditable]'

// Focus cues follow the last input: a key outside a field turns them on, any press turns them off.
export function followKeyboard() {
  const root = document.documentElement
  addEventListener('keydown', ({ key, target }) => {
    if (key === 'Tab' || !(target instanceof Element && target.closest(FIELD))) root.dataset.keys = ''
  }, true)
  addEventListener('pointerdown', () => { delete root.dataset.keys }, true)
}
