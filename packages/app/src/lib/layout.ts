import { createContext, useContext } from 'react'
import { navigate } from '@/lib/router'

export const PhoneBack = createContext(() => navigate('/'))

export function usePhoneBack() {
  return useContext(PhoneBack)
}

const FOCUS_NEXT = 'openhut.focus-composer'

export function focusNextComposer() {
  try { sessionStorage.setItem(FOCUS_NEXT, '1') } catch { return }
}

export function takeComposerFocus(): boolean {
  try {
    const asked = sessionStorage.getItem(FOCUS_NEXT) === '1'
    sessionStorage.removeItem(FOCUS_NEXT)
    return asked
  } catch { return false }
}
