import { useEffect, useState } from 'react'
import { WifiDisconnected01Icon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'

export function NetworkBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine)

  useEffect(() => {
    const up = () => setOffline(false)
    const down = () => setOffline(true)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])

  if (!offline) return null
  return <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+56px)] z-50 flex justify-center px-4">
    <span className="inline-flex items-center gap-2 rounded-full border border-hair bg-ink px-3.5 py-1.5 text-xs font-medium text-card shadow-pop">
      <I icon={WifiDisconnected01Icon} size={14} />
      Offline · Reconnecting…
    </span>
  </div>
}
