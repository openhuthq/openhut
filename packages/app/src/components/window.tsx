import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowExpand01Icon, ArrowShrink01Icon, Cancel01Icon, Clock01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Glyph } from '@/components/glyph'
import { PhoneNav } from '@/components/phone-nav'
import { PhoneHeader, SheetClose } from '@/components/push-list'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle, type PhoneHeading } from '@/components/ui/dialog'
import { I } from '@/components/ui/icon'
import { DesktopNav, PageHeader } from '@/components/ui/page-header'
import type { BrandName } from '@/config/brand-icons'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

export const InWindow = createContext('')

export function PaneHead({ sheet, title, enlarged, onEnlarge, onBack, onClose, children }: { onBack?: () => void; sheet?: boolean; title?: ReactNode; enlarged?: boolean; onEnlarge?: (enlarged: boolean) => void; onClose: () => void; children?: ReactNode }) {
  const phone = useMedia(PHONE)
  const enlarge = onEnlarge && !(phone && sheet)
  const controls = <>
    {children}
    {enlarge && <Button variant="ghost" size="icon" aria-label={enlarged ? 'Shrink' : 'Enlarge'} title={enlarged ? 'Shrink' : 'Enlarge'} onClick={() => onEnlarge(!enlarged)}><I icon={enlarged ? ArrowShrink01Icon : ArrowExpand01Icon} size={16} /></Button>}
  </>
  return <PageHeader title={title}
    leading={phone ? <PhoneNav onClick={onClose} /> : onBack && <DesktopNav back onClick={onBack} />}
    trailing={!phone && <DesktopNav label="Close" onClick={onClose} />}
    actions={children || enlarge ? controls : undefined}
    className={phone ? undefined : cn('mb-0 gap-1 border-b border-hair bg-canvas pr-2 [&_[data-actions]>button]:size-7 [&_[aria-label=Close]]:size-7', onBack ? 'pl-2' : 'pl-4')} />
}

export function PaneBar({ children }: { children: ReactNode }) {
  return <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-hair bg-canvas px-2.5 phone:h-auto phone:min-h-11 phone:pb-1">{children}</div>
}

export function DialogCard({ title, onClose, dismissable, className, children, ...heading }: PhoneHeading & { title?: string; onClose: () => void; dismissable?: boolean; className?: string; children: ReactNode }) {
  const phone = useMedia(PHONE)
  return <Dialog phoneTitle={title} {...heading} size="narrow" dismissable={dismissable} onClose={onClose} className={cn('flex flex-col gap-4 rounded-xl p-5', title && 'phone:px-4', className)}>
    {title && !phone && <PageHeader as={DialogTitle} title={title} trailing={<DesktopNav onClick={onClose} />} className="mb-0 min-h-8 px-0" />}
    {children}
  </Dialog>
}

export function WindowClose({ onClose }: { onClose: () => void }) {
  return <Button variant="ghost" size="icon" aria-label="Close" title="Close (Esc)" className="absolute top-2.5 right-2.5 z-10" onClick={onClose}><I icon={Cancel01Icon} size={16} /></Button>
}

export function AppWindow({ label, back = 'Back', nav, onClose, onEscape, children }: { label: string; back?: string; nav?: ReactNode; onClose: () => void; onEscape?: () => void; children: ReactNode }) {
  const phone = useMedia(PHONE)
  const sidebar = !phone && !!nav
  const content = <section aria-label={label} className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col text-sm phone:overflow-clip', sidebar && 'mx-auto w-full max-w-[820px] pt-5 max-[840px]:pt-0')}>
    <title>{`${label} · OpenHut`}</title>
    {!phone && !sidebar && <WindowClose onClose={onClose} />}
    {children}
  </section>
  return <Dialog size={phone ? 'full' : 'window'} label={label} onClose={onClose} onEscape={onEscape}
    className={sidebar ? 'm-0 h-dvh max-h-none w-full animate-none rounded-none bg-sidebar pt-(--titlebar) shadow-none' : 'phone:flex-col'}>
    <InWindow value={back}><SheetClose value={onClose}>
      {nav}
      {sidebar ? <div className="my-3 mr-3 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-hair bg-canvas desktop:m-0 desktop:rounded-none desktop:border-0 desktop:border-l">{content}</div> : content}
    </SheetClose></InWindow>
  </Dialog>
}

export function SetupSheet({ brand, icon, title, blurb, eta, safe, error, foot, action, onSubmit, onClose, modal, className, children }: {
  brand: BrandName; icon?: ReactNode; className?: string; title: string; blurb: ReactNode; action?: ReactNode; eta?: string; safe?: ReactNode; error?: string; foot: ReactNode
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void; phoneClose?: boolean; modal?: boolean; children?: ReactNode
}) {
  const phone = useMedia(PHONE)
  const back = useContext(InWindow)
  const inWindow = !!back && !modal
  const inset = inWindow && !phone && 'px-[50px] max-[840px]:px-[30px]'
  const [under, setUnder] = useState(false)
  const body = <>
    {phone ? <>
      {inWindow && <PhoneHeader back label={back} title={title} onClose={onClose} action={action} />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-4 phone:in-data-keyboard:hidden">
        <p className="m-0 min-w-0 flex-1 text-sm text-body wrap-anywhere">{blurb}</p>
        {eta && <span className="inline-flex items-center gap-1 text-xs text-mute"><I icon={Clock01Icon} size={12} />{eta}</span>}
      </div>
    </> : <div className={cn('flex shrink-0 items-start gap-3.5 p-5', inWindow && 'items-center pt-8', inset)}>
      {inWindow && <span className="-mx-1.5"><DesktopNav back onClick={onClose} /></span>}
      {icon ?? <Glyph name={brand} size={inWindow ? 30 : 28} />}
      <div className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-2">
          {inWindow ? <h2 className="m-0 text-2xl font-semibold">{title}</h2> : <DialogTitle>{title}</DialogTitle>}
          {eta && <span className="inline-flex items-center gap-1 text-xs text-mute"><I icon={Clock01Icon} size={12} />{eta}</span>}
        </div>
        <p className="m-0 text-sm text-body">{blurb}</p>
      </div>
      {action}
      {!inWindow && <DesktopNav onClick={onClose} />}
    </div>}
    {!children && <div className="phone:flex-1" />}
    {children && <div onScroll={(event) => setUnder(event.currentTarget.scrollTop > 0)} className={cn('flex min-h-0 flex-1 flex-col gap-5 overflow-auto border-t-[0.5px] border-transparent transition-[border-color] px-5 pt-1 pb-5', under && 'border-hair', 'phone:px-4 phone:pb-6 phone:in-data-keyboard:pb-3', inWindow && 'no-scrollbar fade-b flex-initial phone:flex-1', inset)}>{children}</div>}
    {error && <p role="alert" className="m-0 border-t border-hair bg-[color-mix(in_oklch,var(--fail)_8%,transparent)] max-h-24 overflow-y-auto px-5 py-2.5 text-caption text-ink wrap-anywhere">{error}</p>}
    <div className={cn('flex items-center gap-3 border-t-[0.5px] border-hair px-5 py-3 phone:shrink-0 phone:flex-col phone:items-stretch phone:px-4', inWindow && 'border-0 pt-0 phone:border-t-[0.5px] phone:pt-3 [&:not(:has(button:not([data-cancel]),a[href]))]:hidden', inset)}>
      {safe && <span className="min-w-0 flex-1 text-xs text-mute phone:in-data-keyboard:hidden">{safe}</span>}
      <span className={cn('ml-auto flex shrink-0 gap-2 phone:ml-0 phone:flex-wrap phone:[&>*]:h-12 phone:[&>*]:grow phone:[&>*]:justify-center phone:[&>*]:rounded-xl', inWindow && '[&>[data-cancel]]:hidden', inset && '[&>[data-variant$=ghost]]:-mr-2.5')}>{foot}</span>
    </div>
  </>
  const content = onSubmit ? <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>{body}</form> : body
  if (inWindow) return <div ref={phone ? undefined : focusEmpty} className="flex min-h-0 flex-1 flex-col">{content}</div>
  return <DialogCard phoneTitle={title} phoneAction={action} onClose={onClose} className={cn('max-h-[min(640px,calc(100vh-48px))] w-[540px] gap-0 overflow-hidden p-0', className)}>{content}</DialogCard>
}

function focusEmpty(page: HTMLElement | null) {
  if (matchMedia(TOUCH).matches) return
  const fields = page?.querySelectorAll<HTMLInputElement>('input:enabled:not([type=hidden], [aria-hidden])') ?? []
  Array.from(fields).find((field) => !field.value && field.checkVisibility())?.focus({ preventScroll: true })
}

const DOT = { done: 'bg-pass/12 text-pass', now: 'bg-ink text-card', next: 'bg-soft text-body' }

export function Step({ n, title, state = 'next', tag, children }: { n: number; title: string; state?: keyof typeof DOT; tag?: ReactNode; children?: ReactNode }) {
  return <div className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-3 gap-y-2.5">
    <span className={cn('grid size-[22px] place-items-center rounded-full text-xs font-semibold', DOT[state])}>{state === 'done' ? <I icon={Tick02Icon} size={12} /> : n}</span>
    <span className="flex items-center gap-2 text-sm font-medium text-ink">{title}{tag && <span className="text-xs font-normal text-mute">· {tag}</span>}</span>
    {children && <div className="col-start-2 flex flex-col gap-3">{children}</div>}
  </div>
}
