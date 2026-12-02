const mark = (form: HTMLFormElement) => form.toggleAttribute('data-incomplete', !form.checkValidity())

export function guardForms() {
  const check = (event: Event) => {
    const form = (event.target as Element | null)?.closest?.('form')
    if (form) mark(form)
  }
  for (const type of ['input', 'change', 'focusin']) document.addEventListener(type, check, true)
  document.addEventListener('invalid', (event) => event.preventDefault(), true)
  document.addEventListener('focusin', (event) => {
    const field = event.target as HTMLElement
    if (!field.matches?.('input, textarea, select') || !matchMedia('(pointer: coarse)').matches) return
    setTimeout(() => field.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300)
  })
}
