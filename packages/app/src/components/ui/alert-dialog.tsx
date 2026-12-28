import type { ReactNode } from 'react'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { DialogHead, DialogDescription, backdropClass, firstFocusable, PhoneDialogBody, usePopup } from '@/components/ui/dialog'

export function AlertDialog({ title, detail, open, onOpenChange, children }: { title: string; detail?: ReactNode; open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  const layout = usePopup('confirm')
  return <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Backdrop forceRender className={backdropClass('confirm')} />
      <AlertDialogPrimitive.Popup ref={layout.ref} initialFocus={() => layout.phone ? layout.popup.current ?? true : firstFocusable(layout.popup.current)} data-moves={layout.phone || undefined} data-size="confirm" className={layout.className}>
        {layout.framed ? <PhoneDialogBody phoneTitle={title} onClose={() => onOpenChange(false)}>
          {detail && <DialogDescription className="mt-0 px-5 pb-1.5">{detail}</DialogDescription>}
          {children}
        </PhoneDialogBody> : <><DialogHead title={title} subtitle={detail} onClose={layout.phone ? undefined : () => onOpenChange(false)} />{children}</>}
      </AlertDialogPrimitive.Popup>
    </AlertDialogPrimitive.Portal>
  </AlertDialogPrimitive.Root>
}
