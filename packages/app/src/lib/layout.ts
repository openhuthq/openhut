import { createContext, useContext } from 'react'
import { navigate } from '@/lib/router'

export const PhoneBack = createContext(() => navigate('/'))

export function usePhoneBack() {
  return useContext(PhoneBack)
}

const FOCUS_NEXT = 'openhut.focus-composer'

export function focusNextComposer() {
  try { sessionStorage.setItem(FOCUS_NEXT, '1') } catch { return }
  const holder = document.querySelector<HTMLTextAreaElement>('#keep-keyboard') ?? document.body.appendChild(Object.assign(document.createElement('textarea'), { id: 'keep-keyboard', tabIndex: -1, ariaHidden: 'true' }))
  Object.assign(holder.style, { position: 'fixed', bottom: '0', left: '0', width: '1px', height: '1px', opacity: '0', fontSize: '16px' })
  holder.addEventListener('blur', () => holder.remove(), { once: true })
  holder.focus({ preventScroll: true })
}

export function takeComposerFocus(): boolean {
  try {
    const asked = sessionStorage.getItem(FOCUS_NEXT) === '1'
    sessionStorage.removeItem(FOCUS_NEXT)
    return asked
  } catch { return false }
}

const STOP_KEEPS_KEYBOARD_DOWN_MS = 1000

const suppressed = new WeakMap<HTMLTextAreaElement, () => void>()

export function releaseComposer(composer: HTMLTextAreaElement | null) {
  if (composer) suppressed.get(composer)?.()
}

export function keepComposerDown(source: Element | null) {
  const composer = source?.closest('[data-thread-view]')?.querySelector<HTMLTextAreaElement>('textarea[name=text]')
  if (!composer) return
  releaseComposer(composer)
  if (document.activeElement === composer) return
  const away = () => { releaseComposer(composer); composer.blur() }
  const timer = setTimeout(() => releaseComposer(composer), STOP_KEEPS_KEYBOARD_DOWN_MS)
  suppressed.set(composer, () => {
    clearTimeout(timer)
    composer.removeEventListener('focus', away)
    suppressed.delete(composer)
  })
  composer.addEventListener('focus', away, { once: true })
}
