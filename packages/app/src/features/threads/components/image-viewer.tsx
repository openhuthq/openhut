import { PageHeader } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { PHONE, useMedia } from '@/lib/media'
import { share } from '@/lib/share'
import { useState } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Cancel01Icon, Download04Icon, Share03Icon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { Button, Press } from '@/components/ui/button'
import { cn } from '@/lib/utils'

function ImageViewer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const phone = useMedia(PHONE)
  const download = <Button variant="secondary" size="icon" round href={src} download={name} target="_blank" rel="noreferrer" aria-label={`Download ${name}`} title="Download"><I icon={Download04Icon} size={16} /></Button>
  const shareButton = phone && <Button variant="secondary" size="icon" round aria-label={`Share ${name}`} title="Share" onClick={() => void share({ title: name, url: new URL(src, location.href).href })}><I icon={Share03Icon} size={16} /></Button>
  return <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="sheet-backdrop fixed inset-0 z-50 bg-[oklch(0%_0_0/.88)]" />
      <DialogPrimitive.Popup data-theme="dark" aria-label={name} className="fixed inset-0 z-50 flex items-center justify-center p-16 outline-none phone:px-3 phone:pt-[calc(env(safe-area-inset-top)+52px)] phone:pb-[max(16px,env(safe-area-inset-bottom))]" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
        <img src={src} alt={name} className="max-h-full max-w-full rounded-lg object-contain" />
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
