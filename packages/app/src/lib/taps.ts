export function clearSent(box: { value: string; dispatchEvent: (event: Event) => boolean }) {
  box.value = ''
  box.dispatchEvent(new Event('input', { bubbles: true }))
}
