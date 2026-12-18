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

export function keepComposerDown() {
  const composer = document.querySelector('textarea[name=text]')
  if (composer && document.activeElement === composer) return
  const away = (event: FocusEvent) => { if (event.target instanceof HTMLTextAreaElement && event.target.name === 'text') event.target.blur() }
  document.addEventListener('focusin', away, true)
  setTimeout(() => document.removeEventListener('focusin', away, true), STOP_KEEPS_KEYBOARD_DOWN_MS)
}

