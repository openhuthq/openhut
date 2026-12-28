import { useContext, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Dialog } from '@/components/ui/dialog'
import { InWindow, SetupSheet } from '@/components/window'
import { Glyph } from '@/components/glyph'
import { PhoneHeader, PushPage } from '@/components/push-list'
import { ErrorNote } from '@/components/error-note'
import { PHONE, useMedia } from '@/lib/media'

export function ConnectionPage({ title, onClose, modal, children }: { title: string; onClose: () => void; modal?: boolean; children: ReactNode }) {
  const back = useContext(InWindow)
  if (back && !modal) return <div className="contents">
    <PushPage back={back} label={title} onBack={onClose}>{children}</PushPage>
  </div>
  return <Dialog size="full" push label={title} onClose={onClose} className="flex-col">
    <PhoneHeader label={title} title={title} onClose={onClose} />
    {children}
  </Dialog>
}

const BODY = 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-4 wrap-anywhere [&>*]:shrink-0'
const FOOT = 'flex shrink-0 flex-col gap-2 border-t border-hair px-4 py-3 wrap-anywhere [&_button]:h-auto [&_button]:min-h-11 [&_button]:min-w-0 [&_button]:justify-center [&_button]:py-2 [&_button]:text-base [&_button]:whitespace-normal'

export function ConnectionBody({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn(BODY, className)} />
}

export function ConnectionFoot({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn(FOOT, className)} />
}

export function ConnectionSetup(props: ComponentProps<typeof SetupSheet>) {
  const phone = useMedia(PHONE)
  const back = !!useContext(InWindow) && !props.modal
  if (!phone) return <SetupSheet {...props} />
  const { title, onClose, modal, icon, brand, blurb, action, children, error, safe, foot, onSubmit } = props
  const body = <>
    <div className={BODY}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
          {icon ?? <Glyph name={brand} size={26} />}
          <div className="min-w-0 flex-1 text-caption text-body">{blurb}</div>
        </div>
        {action && <div className="grow [&>button]:w-full">{action}</div>}
      </div>
      {children}
    </div>
    {error && <div className="max-h-24 overflow-y-auto px-4 py-2 wrap-anywhere"><ErrorNote message={error} /></div>}
    {foot && <div className={cn(FOOT, back && '[&_[data-cancel]]:hidden [&:not(:has(button:not([data-cancel]),a[href]))]:hidden')}>
      {safe && <span className="text-xs text-mute">{safe}</span>}
      <div className="flex flex-wrap items-center gap-2 [&>*]:min-w-0 [&>*]:grow [&>a]:text-center">{foot}</div>
    </div>}
  </>
  return <ConnectionPage title={title} modal={modal} onClose={onClose}>
    {onSubmit ? <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>{body}</form> : body}
  </ConnectionPage>
}
