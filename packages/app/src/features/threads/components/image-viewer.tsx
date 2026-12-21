import { PageHeader } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { useEdgeSwipe } from '@/lib/edge'
import { haptic } from '@/lib/haptics'
import { PHONE, useMedia } from '@/lib/media'
import { share } from '@/lib/share'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Cancel01Icon, Download04Icon, Share03Icon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { Button, Press } from '@/components/ui/button'
import { cn } from '@/lib/utils'

function usePinchZoom({ target, enabled }: { target: RefObject<HTMLImageElement | null>; enabled: boolean }) {
  const [zoomed, setZoomed] = useState(false)
  useEffect(() => {
    const node = target.current
    if (!enabled || !node) return
    let scale = 1
    let x = 0
    let y = 0
    let lastTap = 0
    let pinch: { dist: number; scale: number } | null = null
    let pan: { x: number; y: number; baseX: number; baseY: number } | null = null
    const span = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    const draw = (animate: boolean) => {
      node.style.transition = animate ? 'transform .2s var(--ease-spring)' : 'none'
      node.style.transform = scale > 1.02 || x || y ? `translate3d(${x}px, ${y}px, 0) scale(${scale})` : ''
    }
    const reset = () => { scale = 1; x = 0; y = 0; setZoomed(false); draw(true) }
    const onStart = (event: TouchEvent) => {
      if (event.touches.length === 2) { pinch = { dist: span(event.touches[0], event.touches[1]) || 1, scale }; pan = null; return }
      if (event.touches.length !== 1) return
      const now = Date.now()
      if (now - lastTap < 280) {
        lastTap = 0
        if (scale > 1.05) return reset()
        scale = 2.2; x = 0; y = 0; setZoomed(true); haptic.selection(); draw(true)
        return
      }
      lastTap = now
      if (scale > 1.05) pan = { x: event.touches[0].clientX, y: event.touches[0].clientY, baseX: x, baseY: y }
    }
    const onMove = (event: TouchEvent) => {
      if (pinch && event.touches.length === 2) {
        event.preventDefault()
        scale = Math.min(4, Math.max(1, pinch.scale * (span(event.touches[0], event.touches[1]) / pinch.dist)))
        if (scale <= 1.02) { x = 0; y = 0 }
        setZoomed(scale > 1.05)
        draw(false)
      } else if (pan && event.touches.length === 1 && scale > 1.05) {
        event.preventDefault()
        x = pan.baseX + event.touches[0].clientX - pan.x
        y = pan.baseY + event.touches[0].clientY - pan.y
        draw(false)
      }
    }
    const onEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null
      if (event.touches.length === 0) { pan = null; if (scale <= 1.05) reset() }
    }
    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: false })
    node.addEventListener('touchend', onEnd, { passive: true })
    node.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', onEnd)
    }
  }, [target, enabled])
  return zoomed
}

export function ImageViewer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const popup = useRef<HTMLDivElement>(null)
  const none = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const phone = useMedia(PHONE)
  const zoomed = usePinchZoom({ target: image, enabled: phone })
  const download = <Button variant="secondary" size="icon" round href={src} download={name} target="_blank" rel="noreferrer" aria-label={`Download ${name}`} title="Download"><I icon={Download04Icon} size={16} /></Button>
  const shareButton = phone && <Button variant="secondary" size="icon" round aria-label={`Share ${name}`} title="Share" onClick={() => void share({ title: name, url: new URL(src, location.href).href })}><I icon={Share03Icon} size={16} /></Button>
  useEdgeSwipe({ page: zoomed ? none : popup, axis: 'both', onBack: onClose })
  return <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="sheet-backdrop fixed inset-0 z-50 bg-[oklch(0%_0_0/.88)]" />
      <DialogPrimitive.Popup ref={phone ? popup : undefined} data-moves={phone || undefined} data-theme="dark" aria-label={name} className="fixed inset-0 z-50 flex items-center justify-center p-16 outline-none phone:px-3 phone:pt-[calc(env(safe-area-inset-top)+52px)] phone:pb-[max(16px,env(safe-area-inset-bottom))]" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
        <img ref={image} src={src} alt={name} className="max-h-full max-w-full rounded-lg object-contain touch-none" />
        {phone ? <PageHeader className="absolute inset-x-0 top-3 phone:top-[env(safe-area-inset-top)] phone:left-[env(safe-area-inset-left)] phone:right-[env(safe-area-inset-right)]"
          leading={<PhoneNav onClick={onClose} />}
          title={<span className="sr-only">{name}</span>}
          actions={<>{shareButton}{download}</>} />
        : <div className="absolute top-3 right-3 flex gap-2">
          {download}
          <Button variant="secondary" size="icon" round onClick={onClose} aria-label="Close" title="Close"><I icon={Cancel01Icon} size={16} /></Button>
        </div>}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}

export function ZoomImage({ src, name, className }: { src: string; name: string; className?: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <Press className={cn('block max-w-full cursor-zoom-in overflow-hidden rounded-lg', className)} onClick={() => setOpen(true)} aria-label={`Open ${name}`}><img src={src} alt={name} className="block h-auto w-full" /></Press>
    {open && <ImageViewer src={src} name={name} onClose={() => setOpen(false)} />}
  </>
}
