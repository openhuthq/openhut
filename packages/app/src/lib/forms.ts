const FIELD = 'input, textarea, select'

const mark = (form: HTMLFormElement) => {
  const incomplete = [...form.elements].some((field) => field.matches(FIELD) && !(field as HTMLInputElement).validity.valid)
  form.toggleAttribute('data-incomplete', incomplete)
  if (form.id) for (const button of document.querySelectorAll(`[type=submit][form="${CSS.escape(form.id)}"]`)) button.toggleAttribute('data-incomplete', incomplete)
}

function nameOf(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const label = field.labels?.[0]?.textContent?.trim() || field.getAttribute('aria-label') || ''
  if (!label || label.split(' ').length > 4) return field.name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label
}

function hint(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  field.parentElement?.querySelector(':scope > [data-hint]')?.remove()
  const line = document.createElement('p')
  line.dataset.hint = ''
  line.className = 'm-0 pt-1 text-caption text-ink before:mr-1.5 before:inline-block before:size-1.5 before:rounded-full before:bg-fail before:align-middle before:content-[""]'
  const name = nameOf(field)
  line.textContent = field.validity.valueMissing ? `Enter the ${name || 'value'}.` : field.title || field.validationMessage
  field.insertAdjacentElement('afterend', line)
  field.addEventListener('input', () => line.remove(), { once: true })
  const shown = field.closest('label') ?? field.parentElement ?? line
  for (const wait of [350, 800]) setTimeout(() => { if (line.isConnected && document.activeElement === field) shown.scrollIntoView({ block: 'nearest' }) }, wait)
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
    const first = field.form?.querySelector<HTMLInputElement>('input:invalid, textarea:invalid, select:invalid')
    if (first !== field) return
    field.focus()
    hint(field)
  }, true)
  document.addEventListener('focusin', (event) => {
    const field = event.target as HTMLElement
    if (!field.matches?.(FIELD) || !matchMedia('(pointer: coarse)').matches) return
    setTimeout(() => { if (document.activeElement === field) field.scrollIntoView({ block: 'nearest' }) }, 300)
  })
}

const composing = new WeakSet<EventTarget>()

if (typeof document !== 'undefined') {
  document.addEventListener('compositionstart', (event) => { if (event.target) composing.add(event.target) }, true)
  document.addEventListener('compositionend', (event) => { if (event.target) composing.delete(event.target) }, true)
  const settled = new WeakSet<HTMLFormElement>()
  document.addEventListener('submit', (event) => {
    const form = event.target
    const field = document.activeElement
    if (!matchMedia('(pointer: coarse)').matches || !(form instanceof HTMLFormElement) || !form.closest('[role=dialog]') || !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !form.contains(field)) return
    if (settled.delete(form)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const { submitter } = event as SubmitEvent
    void committedValue(field).then(() => {
      if (!form.isConnected) return
      settled.add(form)
      form.requestSubmit(submitter)
    })
  }, true)
}

function committedValue(field: HTMLInputElement | HTMLTextAreaElement): Promise<string> {
  return new Promise((resolve) => {
    let quiet: ReturnType<typeof setTimeout> | undefined
    const done = () => {
      clearTimeout(quiet)
      clearTimeout(limit)
      field.removeEventListener('input', wait)
      field.removeEventListener('compositionend', wait)
      resolve(field.value)
    }
    const wait = () => {
      clearTimeout(quiet)
      quiet = setTimeout(done, composing.has(field) ? 500 : 200)
    }
    const limit = setTimeout(done, 2000)
    field.addEventListener('input', wait)
    field.addEventListener('compositionend', wait)
    wait()
  })
}
