import { useEffect, useRef, useState } from 'react'
import RFB from '@novnc/novnc'
import { withBase } from '@/lib/base'
import { cn } from '@/lib/utils'
import { isPaste } from '@/features/computer/live'

const RETRY_MS = 3000
const XK_CONTROL_L = 0xffe3
const XK_V = 0x76

export function Screen({ agentId, control, label, className, onInput, onUp }: { agentId: string; control: boolean; label: string; className?: string; onInput?: () => void; onUp?: (up: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<RFB>(undefined)
  const said = useRef({ control, onUp })
  said.current = { control, onUp }
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!host.current) return
    let stopped = false
    let retry: ReturnType<typeof setTimeout> | undefined
    const rfb = new RFB(host.current, `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${withBase(`/api/agents/${encodeURIComponent(agentId)}/computer/screen`)}`, { shared: true })
    Object.assign(rfb, { scaleViewport: true, background: 'transparent', viewOnly: !said.current.control })
    rfb.addEventListener('connect', () => said.current.onUp?.(true))
    rfb.addEventListener('disconnect', () => {
      if (stopped) return
      said.current.onUp?.(false)
      retry = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS)
    })
    view.current = rfb
    return () => {
      stopped = true
      clearTimeout(retry)
      view.current = undefined
      rfb.disconnect()
    }
  }, [agentId, attempt])
  useEffect(() => {
    if (!view.current) return
    view.current.viewOnly = !control
    if (control) view.current.focus()
  }, [control])
  return <div ref={host} role="application" aria-label={label} className={cn('size-full', control ? 'cursor-default' : 'cursor-not-allowed', className)}
    onPointerDownCapture={() => control && onInput?.()}
    onKeyDownCapture={(event) => {
      if (!control) return
      onInput?.()
      if (isPaste(event)) event.stopPropagation()
    }}
    onPaste={(event) => {
      const rfb = view.current
      if (!control || !rfb) return
      event.preventDefault()
      rfb.clipboardPasteFrom(event.clipboardData.getData('text'))
      rfb.sendKey(XK_CONTROL_L, 'ControlLeft', true)
      rfb.sendKey(XK_V, 'KeyV')
      rfb.sendKey(XK_CONTROL_L, 'ControlLeft', false)
    }} />
}
