import { PageHeader, DesktopNav } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cva, type VariantProps } from 'class-variance-authority'
import { PHONE, TOUCH, dragged, slide, useMedia } from '@/lib/media'
import { sharing } from '@/lib/share'
import { coverBelow, useEdgeSwipe } from '@/lib/edge'
import { clearNavUnder, enterNav } from '@/lib/nav-spring'
import { reducedMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'

const popupVariants = cva('group/dialog fixed inset-0 z-50 overflow-auto phone:overflow-x-hidden phone:overscroll-x-none border-0 bg-card p-0 text-ink transition-opacity duration-150 data-ending-style:opacity-0 phone:data-ending-style:opacity-100', {
  variants: {
    size: {
      default: 'm-auto h-fit max-h-[calc(100dvh-32px)] w-[min(880px,calc(100vw-32px))] rounded-xl shadow-dialog animate-grow',
      narrow: 'm-auto h-fit max-h-[calc(100dvh-32px)] w-[min(560px,calc(100vw-32px))] rounded-xl shadow-dialog animate-grow',
      window: 'm-auto flex h-[min(780px,calc(100vh-96px))] max-h-[calc(100vh-32px)] w-[min(1040px,calc(100vw-32px))] overflow-hidden rounded-xl shadow-dialog outline-none animate-grow',
      full: 'rides-keyboard m-auto flex h-[min(780px,calc(100vh-96px))] max-h-[calc(100vh-32px)] w-[min(1040px,calc(100vw-32px))] overflow-hidden rounded-xl shadow-dialog outline-none animate-grow data-ending-style:pointer-events-none phone:m-0 phone:h-dvh phone:max-h-dvh phone:w-screen phone:rounded-none phone:border-0 phone:bg-canvas phone:pl-[env(safe-area-inset-left)] phone:pr-[env(safe-area-inset-right)] phone:pt-[env(safe-area-inset-top)] phone:pb-[calc(var(--safe-bottom)+var(--kb))] phone:shadow-none phone:transition-[translate] phone:duration-200 phone:ease-(--ease-spring) phone:data-ending-style:translate-y-full phone:animate-rise',
      confirm: 'm-auto h-fit w-[min(440px,calc(100vw-32px))] max-h-[calc(100dvh-32px)] rounded-xl shadow-dialog wrap-anywhere animate-grow',
      sheet: 'my-0 mr-0 ml-auto h-dvh max-h-dvh w-[min(560px,100vw)] rounded-none border-l border-hair shadow-sheet animate-slide',
    },
  },
  defaultVariants: { size: 'default' },
})

const DETENT_SHEET = 'group/dialog rides-keyboard fixed inset-x-0 bottom-0 top-auto z-50 m-0 flex h-auto max-h-[85dvh] w-screen flex-col overflow-hidden rounded-t-[20px] rounded-b-none border-0 border-t border-hair bg-card p-0 text-ink shadow-[0_-12px_40px_oklch(0%_0_0/.18)] outline-none pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pb-[calc(var(--safe-bottom)+var(--kb))] transition-[translate] duration-200 ease-(--ease-spring) data-ending-style:pointer-events-none data-ending-style:translate-y-full animate-rise'

export type DialogSize = NonNullable<VariantProps<typeof popupVariants>['size']>

export function backdropClass(size: DialogSize, nested = false) {
  return cn('sheet-backdrop fixed inset-0 z-50 transition-opacity duration-150 phone:duration-300 data-ending-style:opacity-0 data-ending-style:pointer-events-none', size === 'sheet' ? 'bg-[oklch(0%_0_0/.1)] backdrop-blur-[4px]' : 'bg-[oklch(0%_0_0/.32)] backdrop-blur-[3px]', nested && 'bg-[oklch(0%_0_0/.18)] backdrop-blur-none', 'phone:bg-[oklch(0%_0_0/.35)] phone:backdrop-blur-none')
}

export function SheetHandle() {
  return <div aria-hidden className="hidden shrink-0 justify-center pt-2 pb-1 phone:flex"><span className="h-1 w-9 rounded-full bg-mid" /></div>
}

export function usePopup(size: DialogSize, className?: string) {
  const phone = useMedia(PHONE)
  const detent = phone && (size === 'confirm' || size === 'narrow')
  const framed = phone && size !== 'full' && !detent
  const popup = useRef<HTMLDivElement>(null)
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const ref = useCallback((node: HTMLDivElement | null) => {
    popup.current = node
    setElement(node)
  }, [])

  // On the web the keyboard can pan and shrink only the visual viewport.
  // Native already supplies --kb, so keep the two inset sources separate.
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!phone || !element || !viewport || document.documentElement.hasAttribute('data-native')) return
    const resize = () => {
      if (viewport.scale !== 1) {
        element.removeAttribute('data-keyboard')
        element.style.removeProperty('top')
        element.style.removeProperty('--kb')
        return
      }
      const covered = Math.max(0, Math.round(innerHeight - viewport.height))
      element.toggleAttribute('data-keyboard', covered > 0)
      element.style.top = covered ? `${viewport.offsetTop}px` : ''
      if (covered) element.style.setProperty('--kb', `${covered}px`)
      else element.style.removeProperty('--kb')
      const field = document.activeElement
      if (covered && field instanceof HTMLElement && element.contains(field) && field.matches('input, textarea')) {
        field.scrollIntoView({ block: 'nearest' })
      }
    }
    resize()
    viewport.addEventListener('resize', resize)
    const pan = () => { if (viewport.scale === 1 && element.hasAttribute('data-keyboard')) element.style.top = `${viewport.offsetTop}px` }
    viewport.addEventListener('scroll', pan)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', pan)
      element.style.removeProperty('--kb')
      element.style.removeProperty('top')
      element.removeAttribute('data-keyboard')
    }
  }, [phone, element])
  let resolved = cn(popupVariants({ size }), className)
  if (detent) resolved = DETENT_SHEET
  else if (framed) resolved = cn(popupVariants({ size: 'full' }), 'flex-col')
  return { popup, ref, element, phone, detent, className: resolved, framed }
}

export type PhoneHeading = { phoneTitle?: string; phoneAction?: ReactNode }

export function PhoneDialogBody({ onClose, className, children, phoneTitle, phoneAction }: PhoneHeading & { onClose: () => void; className?: string; children: ReactNode }) {
  return <>
    <PageHeader as={DialogTitle} title={phoneTitle} leading={<PhoneNav onClick={onClose} />} actions={phoneAction} />
    <div data-dialog-body className={cn('relative overflow-auto [&_button[aria-label=Close]]:hidden', className, 'phone:min-h-0 phone:w-full phone:max-w-none phone:pt-0 phone:flex-1 phone:max-h-none phone:overflow-x-hidden phone:wrap-anywhere phone:overscroll-contain phone:rounded-none')}>{children}</div>
  </>
}

const SCROLLING = new Set(['auto', 'scroll'])
const FOCUSABLE = ':is(a[href], button, input:not([type=hidden]), select, textarea, [tabindex]):not(:disabled, [tabindex="-1"])'

export function firstFocusable(popup: HTMLElement | null) {
  const scrolls = (element: HTMLElement) => {
    const style = getComputedStyle(element)
    return (element.scrollHeight > element.clientHeight && SCROLLING.has(style.overflowY)) || (element.scrollWidth > element.clientWidth && SCROLLING.has(style.overflowX))
  }
  const found = [...popup?.querySelectorAll<HTMLElement>('*') ?? []].find((element) => element.checkVisibility({ visibilityProperty: true }) && element.getAttribute('aria-label') !== 'Close' && (element.matches(FOCUSABLE) || scrolls(element)))
  return popup?.querySelector<HTMLElement>('[data-autofocus]') ?? found ?? popup ?? true
}

export function Dialog({ size = 'default', dismissable = true, nested = false, push = false, label, onClose, onEscape, className, children, phoneTitle, phoneAction }: PhoneHeading & { size?: DialogSize; dismissable?: boolean; nested?: boolean; push?: boolean; label?: string; onClose: () => void; onEscape?: () => void; className?: string; children: ReactNode }) {
  const layout = usePopup(size, className)
  const { popup, element: sheet } = layout
  const backdrop = useRef<HTMLDivElement>(null)
  const none = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    clearExits()
    return () => leaveAfter({ sheet: popup.current, backdrop: backdrop.current, push })
  }, [])
  const exit = () => {
    if (onEscape) return onEscape()
    // Desktop Settings and Setup dismiss the entire window. Only their Back buttons pop a level.
    if (size === 'window' && !layout.phone) {
      if (dismissable) onClose()
      return
    }
    // A previous step can still be mounted behind the active page.
    const back = [...popup.current?.querySelectorAll<HTMLButtonElement>('[data-back]') ?? []]
      .find(button => !button.closest('[inert], [aria-hidden=true]') && button.checkVisibility())
    if (back) back.click()
    else if (dismissable) onClose()
  }
  let axis: 'x' | 'y' | 'both' = 'both'
  if (push) axis = 'x'
  else if (layout.detent) axis = 'y'
  useEdgeSwipe({ page: layout.phone && dismissable ? popup : none, axis, onBack: (velocity, direction) => {
    const element = popup.current
    // Pulling the sheet down closes all of it; only a sideways swipe steps back a page.
    if (direction === 'y' && !onEscape) onClose()
    else exit()
    if (push) return
    requestAnimationFrame(() => { if (element?.isConnected && dragged(element)) slide({ element, to: '0 0', velocity, axis: direction }) })
  } })
  useEffect(() => {
    if (!push || !sheet || !matchMedia(PHONE).matches) return
    const uncover = coverBelow(sheet)
    enterNav(sheet)
    return () => {
      uncover()
      clearNavUnder(sheet)
    }
  }, [push, sheet])
  let content = children
  if (layout.framed) content = <PhoneDialogBody phoneTitle={phoneTitle} phoneAction={phoneAction} onClose={onClose} className={className}>{children}</PhoneDialogBody>
  else if (layout.detent) content = <div data-dialog-body className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain [&_button[aria-label=Close]]:hidden', className, 'phone:m-0 phone:w-full phone:max-w-none phone:rounded-none phone:shadow-none')}>{children}</div>
  return <DialogPrimitive.Root open disablePointerDismissal={!dismissable} onOpenChange={(open, details) => {
    if (open) return
    if (details.reason === 'outside-press' && (sharing() || (details.event.target instanceof Element && details.event.target.closest('[data-toasts]')))) return
    if (details.reason === 'escape-key') exit()
    else onClose()
  }}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop ref={backdrop} forceRender className={cn(backdropClass(size, nested), push && 'phone:bg-transparent')} />
      <DialogPrimitive.Popup ref={layout.ref} initialFocus={() => size === 'window' || size === 'full' || layout.framed || layout.detent || matchMedia(TOUCH).matches ? popup.current ?? true : firstFocusable(popup.current)} data-size={size} data-slide={push && layout.phone ? '' : undefined} data-moves={layout.phone || undefined} aria-label={label} className={cn(layout.className, push && 'phone:animate-none')} onMouseDown={keepField}>
        {layout.phone && dismissable && !push && <SheetHandle />}
        {content}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}

function keepField(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('button') && document.activeElement?.matches('input, textarea')) event.preventDefault()
}

function clearExits() {
  document.querySelectorAll('body > [data-dialog-exit]').forEach(node => node.remove())
}

// Capture the original order before removing embedded content so scroll offsets
// still correspond to the same descendants in the outgoing layer.
export function prepareExit(ghost: HTMLElement) {
  const copies = ghost.querySelectorAll('*')
  ghost.inert = true
  ghost.dataset.moves = ''
  ghost.dataset.dialogExit = ''
  for (const node of [ghost, ...copies]) {
    for (const attr of node.getAttributeNames()) {
      if (attr.startsWith('aria-') || ['id', 'role', 'name', 'form', 'for', 'autofocus', 'href', 'action', 'formaction', 'value', 'list', 'data-back', 'data-slide', 'data-popup-open'].includes(attr)) node.removeAttribute(attr)
    }
    if (node.matches('input, textarea')) {
      (node as HTMLInputElement | HTMLTextAreaElement).value = ''
      node.textContent = ''
    }
  }
  ghost.setAttribute('aria-hidden', 'true')
  ghost.querySelectorAll('iframe, object, embed, script, [data-secret], [contenteditable]').forEach(node => node.remove())
  return copies
}

const SENSITIVE = 'input[type=password], [data-secret], [autocomplete=one-time-code]'

function leaveAfter({ sheet, backdrop, push }: { sheet: HTMLElement | null; backdrop: HTMLElement | null; push: boolean }) {
  if (!sheet?.isConnected) return
  const phone = matchMedia(PHONE).matches
  const fade = !phone || reducedMotion()
  clearExits()
  // Pages leave at once on a tap; a sheet goes back down the way it came up.
  if (phone && !dragged(sheet) && (push || sheet.querySelector(SENSITIVE))) return
  const rest = sheet.getBoundingClientRect()
  // A swipe carries the sheet out in the direction of the drag.
  const horizontal = push || (rest.left > 0 && rest.top <= 0)
  const gone = horizontal ? rest.left >= innerWidth - 1 : rest.top >= innerHeight - 1
  const away = fade ? { opacity: '0' } : { translate: horizontal ? '100% 0' : `0 ${innerHeight - rest.top}px` }
  for (const [element, to] of [[backdrop, { opacity: '0' }], [gone ? null : sheet, away]] as const) {
    // Never clone a form containing a secret into a second live DOM tree.
    const sensitive = element?.querySelector(SENSITIVE)
    if (sensitive && !phone) continue
    const ghost = element?.cloneNode(!sensitive)
    if (!(ghost instanceof HTMLElement)) continue
    const copies = prepareExit(ghost)
    Object.assign(ghost.style, { animation: 'none', pointerEvents: 'none', transition: fade ? 'opacity .15s ease-out' : 'translate .28s var(--ease-nav), opacity .28s var(--ease-nav)' })
    document.body.append(ghost)
    // cloneNode resets scroll positions. Keep the outgoing page at the row the user closed.
    if (element === sheet && !sensitive) {
      if (phone) Object.assign(ghost.style, { top: '0px', transform: 'none', translate: `${rest.left}px ${rest.top}px` })
      sheet.querySelectorAll('*').forEach((node, i) => {
        if (node.scrollTop) copies[i].scrollTop = node.scrollTop
        if (node.scrollLeft) copies[i].scrollLeft = node.scrollLeft
      })
    }
    requestAnimationFrame(() => requestAnimationFrame(() => { if (ghost.isConnected) Object.assign(ghost.style, to) }))
    setTimeout(() => ghost.remove(), fade ? 200 : 340)
  }
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-header" className={cn('flex items-start gap-3 border-b border-hair px-5 py-[18px] phone:pt-0 group-data-[size=confirm]/dialog:border-b-0 group-data-[size=confirm]/dialog:pb-1.5 group-data-[size=sheet]/dialog:border-b-0 group-data-[size=sheet]/dialog:pb-1', className)} {...props} />
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('m-0 text-base font-medium', className)} {...props} />
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('mt-1 mb-0 text-mute', className)} {...props} />
}

export function DialogHead({ title, subtitle, onClose }: { title: string; subtitle?: ReactNode; onClose?: () => void }) {
  const phone = useMedia(PHONE)
  return <DialogHeader className="flex-col gap-0">
    <PageHeader as={DialogTitle} title={title} className="mb-0 min-h-0 w-full px-0"
      trailing={!phone && onClose && <DesktopNav onClick={onClose} />} />
    {subtitle && <DialogDescription className="phone:w-full phone:text-center">{subtitle}</DialogDescription>}
  </DialogHeader>
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-footer" className={cn('flex items-center justify-between gap-3 border-t border-hair px-5 py-3 group-data-[size=confirm]/dialog:border-t-0 group-data-[size=sheet]/dialog:overflow-hidden group-data-[size=sheet]/dialog:border-t-0 group-data-[size=sheet]/dialog:[scrollbar-gutter:stable]', className)} {...props} />
}

export function DialogFoot({ error, start, children }: { error?: string; start?: ReactNode; children: ReactNode }) {
  return <DialogFooter>
    {error ? <p data-error className="m-0 min-w-0 flex-1 wrap-anywhere rounded-md bg-[color-mix(in_oklch,var(--fail)_12%,transparent)] px-3 py-2 text-ink" role="alert">{error}</p> : <span className="phone:group-data-[size=confirm]/dialog:hidden">{start}</span>}
    <div className="flex gap-2 phone:group-data-[size=confirm]/dialog:w-full phone:group-data-[size=confirm]/dialog:[&>button]:h-12 phone:group-data-[size=confirm]/dialog:flex-wrap phone:group-data-[size=confirm]/dialog:[&>button]:grow phone:group-data-[size=confirm]/dialog:[&>button]:rounded-xl phone:group-data-[size=confirm]/dialog:[&>button]:justify-center">{children}</div>
  </DialogFooter>
}
