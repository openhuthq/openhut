import { useEffect, useRef, useState, type RefObject } from 'react'
import RFB from '@novnc/novnc'
import { withBase } from '@/lib/base'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { isFatalScreenClose, isPaste, type ScreenFatal } from '@/features/computer/live'

const RETRY_MS = 3000
const XK_CONTROL_L = 0xffe3
const XK_V = 0x76
const KEYS: Record<string, [number, string]> = { Backspace: [0xff08, 'Backspace'], Enter: [0xff0d, 'Enter'], Tab: [0xff09, 'Tab'] }

export function Screen({ botId, control, label, className, keys, retryNonce = 0, stopped = false, onInput, onUp, onFatal }: { botId: string; control: boolean; label: string; className?: string; keys?: RefObject<HTMLTextAreaElement | null>; retryNonce?: number; stopped?: boolean; onInput?: () => void; onUp?: (up: boolean) => void; onFatal?: (error: ScreenFatal) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<RFB>(undefined)
  const said = useRef({ control, onUp, onFatal })
  said.current = { control, onUp, onFatal }
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!host.current || stopped) return
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let fatal: ScreenFatal | undefined
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${withBase(`/api/bots/${encodeURIComponent(botId)}/computer/screen`)}`)
    ws.addEventListener('close', (event) => {
      if (isFatalScreenClose(event.code)) fatal = { code: event.code, reason: event.reason }
    })
    const rfb = new RFB(host.current, ws, { shared: true })
    Object.assign(rfb, { scaleViewport: true, background: 'transparent', viewOnly: !said.current.control })
    rfb.addEventListener('connect', () => said.current.onUp?.(true))
    rfb.addEventListener('disconnect', () => {
      if (cancelled) return
      said.current.onUp?.(false)
      if (fatal) {
        said.current.onFatal?.(fatal)
        return
      }
      // ponytail: retries run on a fixed 3s timer until FAIL_MS; gate on document.hidden or add backoff if background tabs create noise.
      retry = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS)
    })
    view.current = rfb
    return () => {
      cancelled = true
      clearTimeout(retry)
      view.current = undefined
      rfb.disconnect()
    }
  }, [botId, attempt, retryNonce, stopped])
  useEffect(() => {
    if (!view.current) return
    view.current.viewOnly = !control
    if (control) view.current.focus()
  }, [control])
  const typed = (text: string) => {
    const rfb = view.current
    if (!rfb) return
    onInput?.()
    for (const char of text) {
      const point = char.codePointAt(0) ?? 0
      rfb.sendKey(point < 0x100 ? point : 0x1000000 + point, null)
    }
  }
  const phoneKeys = control && keys && <Textarea ref={keys} aria-label="Type on the screen" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="pointer-events-none absolute bottom-0 left-0 size-px min-h-0 resize-none opacity-0"
    onInput={(event) => {
      typed(event.currentTarget.value)
      event.currentTarget.value = ''
    }}
    onKeyDown={(event) => {
      const key = KEYS[event.key]
      if (!key || !view.current) return
      event.preventDefault()
      onInput?.()
      view.current.sendKey(key[0], key[1])
    }} />
  return <>{phoneKeys}<div ref={host} role="application" aria-label={label} className={cn('size-full', control ? 'cursor-default' : 'cursor-not-allowed', className)}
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
    }} /></>
}
