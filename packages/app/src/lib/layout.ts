import { createContext, useContext } from 'react'
import { navigate } from '@/lib/router'

export const PhoneBack = createContext(() => navigate('/'))

export function usePhoneBack() {
  return useContext(PhoneBack)
}
