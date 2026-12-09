import { useLayoutEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cva, type VariantProps } from 'class-variance-authority'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ICONS } from '@/components/icons'
import { PHONE, TOUCH } from '@/lib/media'
import { sharing } from '@/lib/share'
import { cn } from '@/lib/utils'

const SHEET = 'rides-keyboard phone:data-ending-style:translate-y-full data-ending-style:pointer-events-none phone:origin-top phone:data-nested-dialog-open:scale-[.94] phone:data-nested-dialog-open:-translate-y-[10px] phone:data-nested-dialog-open:brightness-90 phone:mx-0 phone:mb-(--kb) phone:mt-auto phone:max-h-[calc(100dvh-env(safe-area-inset-top)-10px-var(--kb))] phone:w-screen phone:max-w-none phone:rounded-t-[22px] phone:rounded-b-none phone:border-0 phone:pt-3 phone:pb-(--safe-bottom) phone:shadow-[0_-8px_40px_oklch(0%_0_0/.18)] phone:animate-[sheetup_.42s_var(--ease-spring)]'
const TALL = 'phone:h-[calc(100dvh-env(safe-area-inset-top)-10px-var(--kb))]'
const FITS = 'phone:h-fit'

const popupVariants = cva('group/dialog fixed inset-0 z-50 overflow-auto border-0 bg-card p-0 text-ink', {
  variants: {
    size: {
      default: [SHEET, FITS, 'm-auto h-fit w-[min(880px,calc(100vw-32px))] rounded-xl shadow-dialog animate-grow'],
      narrow: [SHEET, FITS, 'm-auto h-fit w-[min(560px,calc(100vw-32px))] rounded-xl shadow-dialog animate-grow'],
      window: [SHEET, TALL, 'phone:pb-0 m-auto flex h-[min(780px,calc(100vh-96px))] max-h-[calc(100vh-32px)] w-[min(1040px,calc(100vw-32px))] overflow-hidden rounded-xl shadow-dialog outline-none animate-grow'],
      full: 'm-auto flex h-[min(780px,calc(100vh-96px))] max-h-[calc(100vh-32px)] w-[min(1040px,calc(100vw-32px))] overflow-hidden rounded-xl shadow-dialog outline-none animate-grow data-ending-style:pointer-events-none phone:m-0 phone:h-dvh phone:max-h-dvh phone:w-screen phone:rounded-none phone:pt-[env(safe-area-inset-top)] phone:pb-(--safe-bottom) phone:shadow-none phone:transition-[translate] phone:duration-300 phone:data-ending-style:translate-y-full phone:animate-[sheetup_.42s_var(--ease-spring)]',
      confirm: 'rides-keyboard m-auto h-fit w-[min(440px,calc(100vw-32px))] rounded-xl shadow-dialog animate-grow phone:transition-[translate] phone:duration-300 phone:data-ending-style:translate-y-[120%] data-ending-style:pointer-events-none phone:mb-[calc(8px+var(--safe-bottom)+var(--kb))] phone:w-[calc(100vw-16px)] phone:rounded-[22px] phone:animate-[sheetup_.42s_var(--ease-spring)]',
      sheet: [SHEET, TALL, 'my-0 mr-0 ml-auto h-dvh max-h-dvh w-[min(560px,100vw)] rounded-none border-l border-hair shadow-sheet animate-sheetin'],
    },
  },
  defaultVariants: { size: 'default' },
})

export type DialogSize = NonNullable<VariantProps<typeof popupVariants>['size']>

export function backdropClass(size: DialogSize, nested = false) {
  return cn('fixed inset-0 z-50 phone:transition-opacity phone:duration-300 phone:data-ending-style:opacity-0 data-ending-style:pointer-events-none', size === 'sheet' ? 'bg-[oklch(0%_0_0/.1)] backdrop-blur-[4px]' : 'bg-[oklch(0%_0_0/.32)] backdrop-blur-[3px]', nested && 'bg-[oklch(0%_0_0/.18)] backdrop-blur-none', 'phone:bg-[oklch(0%_0_0/.25)] phone:backdrop-blur-none')
}

export function popupClass(size: DialogSize, className?: string) {
  return cn(popupVariants({ size }), className)
}

const SCROLLING = new Set(['auto', 'scroll'])
const FOCUSABLE = ':is(a[href], button, input:not([type=hidden]), select, textarea, [tabindex]):not(:disabled, [tabindex="-1"])'

export function firstFocusable(popup: HTMLElement | null) {
  const scrolls = (element: HTMLElement) => {
    const style = getComputedStyle(element)
    return (element.scrollHeight > element.clientHeight && SCROLLING.has(style.overflowY)) || (element.scrollWidth > element.clientWidth && SCROLLING.has(style.overflowX))
  }
  const found = [...popup?.querySelectorAll<HTMLElement>('*') ?? []].find((element) => element.checkVisibility({ visibilityProperty: true }) && element.getAttribute('aria-label') !== 'Close' && (element.matches(FOCUSABLE) || scrolls(element)))
  return popup?.querySelector<HTMLElement>('[data-autofocus]') ?? found ?? true
}

export function Dialog({ size = 'default', dismissable = true, nested = false, label, onClose, onEscape, className, children }: { size?: DialogSize; dismissable?: boolean; nested?: boolean; label?: string; onClose: () => void; onEscape?: () => void; className?: string; children: ReactNode }) {
  const popup = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { toast.dismiss(); return () => leaveAfter({ sheet: popup.current, backdrop: backdrop.current }) }, [])
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  useSwipeDown({ sheet, backdrop, onClose, on: size !== 'confirm' && size !== 'full' })
  return <DialogPrimitive.Root open disablePointerDismissal={!dismissable} onOpenChange={(open, details) => {
    if (open) return
    if (details.reason === 'outside-press' && (sharing() || (details.event.target instanceof Element && details.event.target.closest('[data-toasts]')))) return
    const back = popup.current?.querySelector<HTMLElement>('[data-back]')
    if (details.reason === 'escape-key' && onEscape) onEscape()
    // Esc steps back one view inside the dialog (a sheet over Apps, a Models step) before it closes the dialog.
    else if (details.reason === 'escape-key' && back?.checkVisibility()) back.click()
    else if (dismissable || details.reason !== 'escape-key') onClose()
  }}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop ref={backdrop} forceRender className={backdropClass(size, nested)} />
      <DialogPrimitive.Popup ref={(element: HTMLDivElement | null) => { popup.current = element; setSheet(element) }} initialFocus={() => size === 'window' || size === 'full' || matchMedia(TOUCH).matches ? popup.current ?? true : firstFocusable(popup.current)} data-size={size} aria-label={label} className={popupClass(size, className)} onMouseDown={keepField}>
        {size !== 'confirm' && size !== 'full' && <Grabber />}
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}

function keepField(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('button') && document.activeElement?.matches('input, textarea')) event.preventDefault()
}

function leaveAfter({ sheet, backdrop }: { sheet: HTMLElement | null; backdrop: HTMLElement | null }) {
  if (!sheet?.isConnected || !matchMedia(PHONE).matches) return
  const rest = sheet.getBoundingClientRect()
  const gone = rest.top >= innerHeight - 1
  for (const [element, to] of [[backdrop, { opacity: '0' }], [gone ? null : sheet, { translate: `0 ${innerHeight - rest.top}px` }]] as const) {
    const ghost = element?.cloneNode(true)
    if (!(ghost instanceof HTMLElement)) continue
    ghost.removeAttribute('id')
    ghost.setAttribute('aria-hidden', 'true')
    Object.assign(ghost.style, { animation: 'none', pointerEvents: 'none', transition: 'translate .32s cubic-bezier(.32, .72, 0, 1), opacity .28s ease-out' })
    document.body.append(ghost)
    requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(ghost.style, to)))
    setTimeout(() => ghost.remove(), 400)
  }
}

function Grabber() {
  return <div aria-hidden className="pointer-events-none absolute top-0 left-1/2 z-20 hidden h-7 w-28 -translate-x-1/2 justify-center pt-2 phone:flex">
    <span className="h-[5px] w-9 rounded-full bg-mid" />
  </div>
}

const JITTER_PX = 8
const FLICK_MS = 80
const FLICK_SPEED = 0.5
const SETTLE = 'translate .3s cubic-bezier(.22, 1, .36, 1)'
const LEAVE_MS = 240

function useSwipeDown({ sheet, backdrop, onClose, on }: { sheet: HTMLDivElement | null; backdrop: { current: HTMLDivElement | null }; onClose: () => void; on: boolean }) {
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    if (!on || !sheet) return
    let start: { y: number; scroller: HTMLElement | null } | null = null
    let dragging = false
    let trail: { y: number; at: number }[] = []
    const shade = (value: string) => { if (backdrop.current) backdrop.current.style.opacity = value }
    const down = (event: TouchEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (!matchMedia(PHONE).matches || event.touches.length > 1 || target?.closest('input, textarea, [contenteditable], [data-no-swipe]')) return
      start = { y: event.touches[0].clientY, scroller: scrollerOf({ from: target, sheet }) }
      trail = [{ y: start.y, at: event.timeStamp }]
      dragging = false
    }
    const move = (event: TouchEvent) => {
      if (!start) return
      const y = event.touches[0].clientY
      const moved = y - start.y
      trail = [...trail.filter((each) => event.timeStamp - each.at < FLICK_MS), { y, at: event.timeStamp }]
      if (!dragging) {
        if (moved < -JITTER_PX || (start.scroller && start.scroller.scrollTop > 0)) { start = null; return }
        if (moved < JITTER_PX) return
        dragging = true
        start.y += JITTER_PX
      }
      event.preventDefault()
      const offset = Math.max(0, y - start.y)
      sheet.style.transition = 'none'
      sheet.style.translate = `0 ${offset}px`
      shade(String(Math.max(0, 1 - offset / sheet.offsetHeight)))
    }
    const up = (event: TouchEvent) => {
      if (!start || !dragging) { start = null; return }
      const y = event.changedTouches[0]?.clientY ?? start.y
      const moved = y - start.y
      const first = trail[0] ?? { y, at: event.timeStamp }
      const speed = (y - first.y) / Math.max(1, event.timeStamp - first.at)
      start = null
      dragging = false
      sheet.style.transition = SETTLE
      if (moved > sheet.offsetHeight / 4 || (speed > FLICK_SPEED && moved > 24)) {
        sheet.style.translate = `0 ${innerHeight}px`
        shade('0')
        setTimeout(() => close.current(), LEAVE_MS)
        return
      }
      sheet.style.translate = '0 0'
      shade('')
    }
    sheet.addEventListener('touchstart', down, { passive: true })
    sheet.addEventListener('touchmove', move, { passive: false })
    sheet.addEventListener('touchend', up)
    sheet.addEventListener('touchcancel', up)
    return () => {
      sheet.removeEventListener('touchstart', down)
      sheet.removeEventListener('touchmove', move)
      sheet.removeEventListener('touchend', up)
      sheet.removeEventListener('touchcancel', up)
    }
  }, [sheet, backdrop, on])
}

function scrollerOf({ from, sheet }: { from: Element | null; sheet: HTMLElement }): HTMLElement | null {
  for (let element = from; element && element !== sheet; element = element.parentElement) {
    if (element instanceof HTMLElement && element.scrollHeight > element.clientHeight && SCROLLING.has(getComputedStyle(element).overflowY)) return element
  }
  return sheet.scrollHeight > sheet.clientHeight ? sheet : null
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-header" className={cn('flex items-start gap-3 border-b border-hair px-5 py-[18px] group-data-[size=confirm]/dialog:border-b-0 group-data-[size=confirm]/dialog:pb-1.5 group-data-[size=sheet]/dialog:border-b-0 group-data-[size=sheet]/dialog:pb-1', className)} {...props} />
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('m-0 text-base font-medium', className)} {...props} />
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('mt-1 mb-0 text-mute', className)} {...props} />
}

export function DialogHead({ title, subtitle, onClose }: { title: string; subtitle?: ReactNode; onClose?: () => void }) {
  return <DialogHeader>
    <div className="min-w-0 flex-1"><DialogTitle className="phone:group-data-[size=confirm]/dialog:text-[17px]/[22px] phone:group-data-[size=confirm]/dialog:font-semibold">{title}</DialogTitle>{subtitle && <DialogDescription className="phone:group-data-[size=confirm]/dialog:text-[13px]/[18px]">{subtitle}</DialogDescription>}</div>
    {onClose && <Button variant="ghost" type="button" size="icon-sm" onClick={onClose} aria-label="Close" title="Close">{ICONS.x}</Button>}
  </DialogHeader>
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-footer" className={cn('flex items-center justify-between gap-3 border-t border-hair px-5 py-3 group-data-[size=confirm]/dialog:border-t-0 group-data-[size=sheet]/dialog:overflow-hidden group-data-[size=sheet]/dialog:border-t-0 group-data-[size=sheet]/dialog:[scrollbar-gutter:stable]', className)} {...props} />
}

export function DialogFoot({ error, start, children }: { error?: string; start?: ReactNode; children: ReactNode }) {
  return <DialogFooter>
    {error ? <p data-error className="m-0 min-w-0 flex-1 rounded-md bg-[color-mix(in_oklch,var(--fail)_12%,transparent)] px-3 py-2 text-ink" role="alert">{error}</p> : <span className="phone:group-data-[size=confirm]/dialog:hidden">{start}</span>}
    <div className="flex gap-2 phone:group-data-[size=confirm]/dialog:w-full phone:group-data-[size=confirm]/dialog:[&>button]:h-12 phone:group-data-[size=confirm]/dialog:[&>button]:flex-1 phone:group-data-[size=confirm]/dialog:[&>button]:rounded-xl phone:group-data-[size=confirm]/dialog:[&>button]:justify-center">{children}</div>
  </DialogFooter>
}
