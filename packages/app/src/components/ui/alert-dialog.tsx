import { useRef, type ReactNode } from 'react'
import { useEdgeSwipe } from '@/lib/edge'
import { slide } from '@/lib/media'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { DialogHead, DialogDescription, backdropClass, PhoneDialogBody, usePopup } from '@/components/ui/dialog'

export function AlertDialog({ title, detail, open, onOpenChange, children }: { title: string; detail?: ReactNode; open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  const layout = usePopup('confirm')
  const none = useRef<HTMLDivElement>(null)
  useEdgeSwipe({ page: layout.framed && open ? layout.popup : none, onBack: () => {
    // A busy confirmation may decline dismissal.
    if (layout.popup.current) slide({ element: layout.popup.current, to: '0 0' })
    onOpenChange(false)
  } })
  return <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Backdrop forceRender className={backdropClass('confirm')} />
      <AlertDialogPrimitive.Popup ref={layout.ref} data-moves={layout.framed || undefined} data-size="confirm" className={layout.className}>
        {layout.framed ? <PhoneDialogBody phoneTitle={title} onClose={() => onOpenChange(false)}>
          {detail && <DialogDescription className="mt-0 px-5 pb-1.5">{detail}</DialogDescription>}
          {children}
        </PhoneDialogBody> : <><DialogHead title={title} subtitle={detail} onClose={() => onOpenChange(false)} />{children}</>}
      </AlertDialogPrimitive.Popup>
    </AlertDialogPrimitive.Portal>
  </AlertDialogPrimitive.Root>
}
