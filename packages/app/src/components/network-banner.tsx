import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { WifiDisconnected01Icon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'

export function NetworkBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine)

  useEffect(() => {
    const sync = (connected: boolean) => setOffline(!connected)
    const up = () => sync(true)
    const down = () => sync(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    let stop: (() => void) | undefined
    if (Capacitor.isNativePlatform()) {
      void import('@capacitor/network').then(async ({ Network }) => {
        const status = await Network.getStatus().catch(() => undefined)
        if (status) sync(status.connected)
        const handle = await Network.addListener('networkStatusChange', ({ connected }) => sync(connected))
        stop = () => void handle.remove()
      }).catch(() => undefined)
    }
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
      stop?.()
    }
  }, [])

  if (!offline) return null
  return <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+8px)] z-50 flex justify-center px-4">
    <span className="inline-flex items-center gap-2 rounded-full border border-hair bg-ink px-3.5 py-1.5 text-xs font-medium text-card shadow-pop">
      <I icon={WifiDisconnected01Icon} size={14} />
      Offline · Reconnecting…
    </span>
  </div>
}
