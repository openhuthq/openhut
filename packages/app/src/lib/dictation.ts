import { useSyncExternalStore } from 'react'
import { useProviders } from '@/lib/queries/models'

const KEY = 'dictation'

function subscribe(onChange: () => void) {
  addEventListener('dictationchange', onChange)
  return () => removeEventListener('dictationchange', onChange)
}

function savedOff(): boolean {
  try { return localStorage.getItem(KEY) === 'off' } catch { return false }
}

export function setDictation(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, 'off')
  } catch { return }
  dispatchEvent(new Event('dictationchange'))
}

export function useDictation() {
  const providers = useProviders()
  const off = useSyncExternalStore(subscribe, savedOff)
  const key = !!providers.data?.some((provider) => provider.id === 'openrouter' && provider.connected)
  return { key, on: key && !off }
}
