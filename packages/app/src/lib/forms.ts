const FIELD = 'input, textarea, select'

const mark = (form: HTMLFormElement) => form.toggleAttribute('data-incomplete', [...form.elements].some((field) => 'validity' in field && !(field as HTMLInputElement).validity.valid))

function nameOf(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const label = field.labels?.[0]?.textContent?.trim() || field.getAttribute('aria-label') || ''
  return /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label
}

function hint(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  field.parentElement?.querySelector(':scope > [data-hint]')?.remove()
  const line = document.createElement('p')
  line.dataset.hint = ''
  line.className = 'm-0 pt-1 text-[13px] text-fail'
  const name = nameOf(field)
  line.textContent = field.validity.valueMissing ? `Enter ${name ? `the ${name}` : 'this'}.` : field.validationMessage
  field.insertAdjacentElement('afterend', line)
  field.addEventListener('input', () => line.remove(), { once: true })
}

export function guardForms() {
  let queued = false
  const markAll = () => {
    queued = false
    for (const form of document.querySelectorAll('form')) mark(form)
  }
  new MutationObserver(() => {
    if (queued) return
    queued = true
    requestAnimationFrame(markAll)
  }).observe(document.body, { childList: true, subtree: true })
  const check = (event: Event) => {
    const form = (event.target as Element | null)?.closest?.('form')
    if (form) mark(form)
  }
  for (const type of ['input', 'change']) document.addEventListener(type, check, true)
  document.addEventListener('invalid', (event) => {
    event.preventDefault()
    const field = event.target as HTMLInputElement
    const first = field.form?.querySelector<HTMLInputElement>(':invalid')
    if (first !== field) return
    field.focus()
    hint(field)
  }, true)
  document.addEventListener('focusin', (event) => {
    const field = event.target as HTMLElement
    if (!field.matches?.(FIELD) || !matchMedia('(pointer: coarse)').matches) return
    setTimeout(() => field.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300)
  })
}
