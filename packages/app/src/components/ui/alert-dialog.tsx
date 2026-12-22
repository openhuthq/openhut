import { useRef, type ReactNode } from 'react'
import { useEdgeSwipe } from '@/lib/edge'
import { slide } from '@/lib/media'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { DialogHead, DialogDescription, backdropClass, PhoneDialogBody, SheetHandle, usePopup } from '@/components/ui/dialog'

export function AlertDialog({ title, detail, open, onOpenChange, children }: { title: string; detail?: ReactNode; open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  const layout = usePopup('confirm')
  const none = useRef<HTMLDivElement>(null)
  useEdgeSwipe({ page: layout.phone && open ? layout.popup : none, axis: layout.detent ? 'y' : 'x', onBack: (velocity, axis) => {
    const element = layout.popup.current
    if (!element) return onOpenChange(false)
    slide({ element, to: axis === 'y' ? '0 100%' : '100% 0', velocity, axis, done: () => {
      onOpenChange(false)
      // A busy confirmation may decline dismissal.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (element.isConnected && !element.hasAttribute('data-ending-style')) slide({ element, to: '0 0', axis })
      }))
    } })
  } })
  return <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Backdrop forceRender className={backdropClass('confirm')} />
      <AlertDialogPrimitive.Popup ref={layout.ref} data-moves={layout.phone || undefined} data-size="confirm" className={layout.className}>
        {layout.framed ? <PhoneDialogBody phoneTitle={title} onClose={() => onOpenChange(false)}>
          {detail && <DialogDescription className="mt-0 px-5 pb-1.5">{detail}</DialogDescription>}
          {children}
        </PhoneDialogBody> : <>{layout.detent && <SheetHandle />}<DialogHead title={title} subtitle={detail} onClose={() => onOpenChange(false)} />{children}</>}
      </AlertDialogPrimitive.Popup>
    </AlertDialogPrimitive.Portal>
  </AlertDialogPrimitive.Root>
}
