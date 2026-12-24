import { cloneElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type HTMLAttributes, type ReactElement, type ReactNode } from 'react'
import { ContextMenu } from '@base-ui/react/context-menu'
import { Menu } from '@base-ui/react/menu'
import { cva, type VariantProps } from 'class-variance-authority'
import { Icon } from '@/components/ui/icon'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { usePath } from '@/lib/router'
import { withoutBase } from '@/lib/base'
import { menuPress } from './menu-press'

export const DropdownMenu = Menu.Root
export const DropdownMenuTrigger = Menu.Trigger

export const menuPopupClass = 'max-h-(--available-height) overflow-y-auto overscroll-contain pointer-coarse:p-0 pointer-coarse:overflow-x-hidden pointer-coarse:[&>[role^=menuitem]]:rounded-none pointer-coarse:[&>[role^=menuitem]:has(svg):not(:has([data-check]))]:flex-row-reverse pointer-coarse:[&>[role^=menuitem]:has(svg):not(:has([data-check]))]:justify-between pointer-coarse:[&>[role^=menuitem]+[role^=menuitem]]:shadow-[inset_0_1px_0_var(--hair)] pointer-coarse:[&>[role=separator]]:m-0 w-max max-w-[min(var(--available-width),280px)] min-w-40 origin-(--transform-origin) rounded-lg border border-hair bg-card dark:bg-[color-mix(in_oklch,var(--raised)_55%,var(--card))] dark:border-mid p-1 text-sm shadow-menu outline-none [transition:opacity_.1s,scale_.1s] data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:pointer-events-none data-starting-style:scale-95 data-starting-style:opacity-0'

export const PHONE_SHEET = {
  backdrop: 'sheet-backdrop fixed inset-0 z-50 hidden bg-[oklch(0%_0_0/.35)] transition-opacity duration-200 data-ending-style:opacity-0 data-ending-style:pointer-events-none data-starting-style:opacity-0 phone:block',
  positioner: 'phone:!inset-auto phone:!right-0 phone:!bottom-0 phone:!left-0 phone:!transform-none',
  popup: 'phone:max-h-[min(78dvh,var(--available-height,78dvh))] phone:w-full phone:max-w-none phone:min-w-0 phone:origin-bottom phone:overflow-auto phone:rounded-t-[20px] phone:rounded-b-none phone:border-x-0 phone:border-b-0 phone:pb-[calc(12px+var(--safe-bottom)+var(--kb))] phone:shadow-[0_-10px_40px_oklch(0%_0_0/.2)] phone:animate-rise phone:data-ending-style:translate-y-full phone:data-ending-style:scale-100',
}

export function DropdownMenuContent({ className, side = 'bottom', align = 'start', sideOffset = 4, anchored: pinned = false, edge, children, ...props }: ComponentProps<typeof Menu.Popup> & Pick<ComponentProps<typeof Menu.Positioner>, 'align' | 'side' | 'sideOffset'> & { anchored?: boolean; edge?: number }) {
  const phone = useMedia(PHONE)
  const anchored = pinned || !phone
  return <Menu.Portal>
    <Menu.Backdrop className={anchored ? 'fixed inset-0 z-50' : PHONE_SHEET.backdrop} />
    <Menu.Positioner className={cn('z-50 outline-none', !anchored && PHONE_SHEET.positioner)} side={side} align={align} sideOffset={sideOffset} collisionPadding={anchored ? { ...CLEAR_STATUS_BAR, ...edge !== undefined && { left: edge, right: edge } } : 0}>
      <Menu.Popup data-moves={phone || undefined} className={cn(menuPopupClass, anchored ? 'min-w-[min(220px,var(--available-width))] phone:rounded-xl' : PHONE_SHEET.popup, className)} {...props}>
        {!anchored && <div aria-hidden className="flex justify-center pt-2 pb-1"><span className="h-1 w-9 rounded-full bg-mid" /></div>}
        {children}
      </Menu.Popup>
    </Menu.Positioner>
  </Menu.Portal>
}

const CLEAR_STATUS_BAR = { top: 64, right: 16, bottom: 16, left: 16 }

export const fieldMenuClass = 'max-h-[min(360px,var(--available-height))] w-(--anchor-width) max-w-(--available-width) min-w-0 overflow-y-auto overscroll-contain pointer-coarse:min-w-[min(270px,var(--available-width))] pointer-coarse:overflow-y-auto'
const ROW_MENU = 'w-max max-w-[min(var(--available-width),280px)] min-w-50'

export const menuItemVariants = cva('flex shrink-0 cursor-default items-center rounded-md px-2 text-sm whitespace-nowrap outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-tint [&_svg]:shrink-0', {
  variants: {
    variant: { default: "text-ink [&_svg:not([class*='text-'])]:text-mute", destructive: 'text-fail [&_svg]:text-fail' },
    size: { default: 'h-8 gap-2 phone:h-11 phone:rounded-xl phone:px-3' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
})

export function DropdownMenuItem({ className, variant, size, ...props }: ComponentProps<typeof Menu.Item> & VariantProps<typeof menuItemVariants>) {
  return <Menu.Item className={cn(menuItemVariants({ variant, size }), className)} {...props} />
}

export const MENU_TICK = <Icon icon={Tick02Icon} size={16} className="text-ink" />

export function MenuCheck({ on }: { on: boolean }) {
  return <span data-check className="ml-auto grid size-4 shrink-0 place-items-center">{on && MENU_TICK}</span>
}

export function DropdownMenuCheckboxItem({ className, size, children, ...props }: Omit<ComponentProps<typeof Menu.CheckboxItem>, 'children'> & Pick<VariantProps<typeof menuItemVariants>, 'size'> & { children: ReactNode }) {
  return <Menu.CheckboxItem className={cn(menuItemVariants({ size }), className)} {...props}>
    {children}
    <span data-check className="ml-auto grid size-4 shrink-0 place-items-center"><Menu.CheckboxItemIndicator className="flex">{MENU_TICK}</Menu.CheckboxItemIndicator></span>
  </Menu.CheckboxItem>
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex items-center gap-2 px-2 py-1.5 text-xs text-mute', className)} {...props} />
}

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn('-mx-1 my-1 h-px bg-hair', className)} {...props} />
}

export const DropdownMenuSub = Menu.SubmenuRoot
export const DropdownMenuFilter = Menu.FilterProvider
export const DropdownMenuInput = Menu.Input
export const DropdownMenuList = Menu.List
export const DropdownMenuEmpty = Menu.Empty

export function DropdownMenuSubTrigger({ className, size, ...props }: ComponentProps<typeof Menu.SubmenuTrigger> & Pick<VariantProps<typeof menuItemVariants>, 'size'>) {
  return <Menu.SubmenuTrigger className={cn(menuItemVariants({ size }), 'data-popup-open:bg-tint', className)} {...props} />
}

type Opened = { x: number; y: number; touch: boolean }

export function LongPressMenu(props: { openOnTap?: boolean; menu: ReactNode; children: ReactElement; cancelOnDrag?: boolean }) {
  const press = useMemo(() => props.cancelOnDrag ? menuPress() : null, [props.cancelOnDrag])
  const [opened, setOpened] = useState<Opened>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const start = useRef<{ x: number; y: number }>(undefined)
  if (opened) return <ArmedLongPressMenu {...props} opened={opened} onDismiss={props.openOnTap ? () => setOpened(undefined) : undefined} />
  const cancel = () => { clearTimeout(timer.current); start.current = undefined }
  const child = props.children as ReactElement<HTMLAttributes<HTMLElement>>
  const own = child.props
  return cloneElement(child, {
    ...press?.handlers,
    style: { ...own.style, WebkitTouchCallout: 'none' },
    onClick: (event) => {
      own.onClick?.(event)
      if (!props.openOnTap || event.defaultPrevented || press?.dragged() || !window.getSelection()?.isCollapsed) return
      if ((event.target as Element).closest('a,button,input,textarea,select,summary,video,audio,[role="button"]')) return
      setOpened({ x: event.clientX, y: event.clientY, touch: true })
    },
    onContextMenu: (event) => {
      own.onContextMenu?.(event)
      if (event.defaultPrevented) return
      event.preventDefault()
      if (press?.dragged()) return
      setOpened({ x: event.clientX, y: event.clientY, touch: false })
    },
    onTouchStart: (event) => {
      own.onTouchStart?.(event)
      cancel()
      if (event.touches.length !== 1) return
      const { clientX: x, clientY: y } = event.touches[0]
      start.current = { x, y }
      timer.current = setTimeout(() => {
        if (press?.dragged()) return
        setOpened({ x, y, touch: true })
      }, LONG_PRESS)
    },
    onTouchMove: (event) => {
      own.onTouchMove?.(event)
      const touch = event.touches[0]
      if (start.current && (event.touches.length !== 1 || Math.abs(touch.clientX - start.current.x) > 10 || Math.abs(touch.clientY - start.current.y) > 10)) cancel()
    },
    onTouchEnd: (event) => { own.onTouchEnd?.(event); cancel() },
    onTouchCancel: (event) => { own.onTouchCancel?.(event); cancel() },
  })
}

const LONG_PRESS = 500

function ArmedLongPressMenu({ menu, children, cancelOnDrag, opened, onDismiss }: { onDismiss?: () => void; menu: ReactNode; children: ReactElement; cancelOnDrag?: boolean; opened: Opened }) {
  const press = useMemo(() => cancelOnDrag ? menuPress() : null, [cancelOnDrag])
  const trigger = useRef<HTMLDivElement>(null)
  const [hole, setHole] = useState<DOMRect>()
  const coarse = useMedia(TOUCH)
  const touch = opened.touch || coarse
  const path = usePath()
  const [open, setOpen] = useState(true)
  const [point] = useState(() => opened.touch ? undefined : { getBoundingClientRect: () => DOMRect.fromRect({ x: opened.x, y: opened.y, width: 0, height: 0 }) })
  const first = useRef(true)
  useLayoutEffect(() => {
    const rect = trigger.current?.getBoundingClientRect()
    if (rect) setHole(inside(rect))
  }, [])
  useEffect(() => {
    if (first.current) first.current = false
    else setOpen(false)
    const hidden = () => { if (document.hidden) setOpen(false) }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [path])
  const change = (next: boolean) => {
    if (next && press?.dragged()) return
    const rect = trigger.current?.getBoundingClientRect()
    if (next && (!rect || withoutBase(location.pathname) !== path || pressedOn !== path || rect.right <= 0 || rect.left >= innerWidth)) return
    setOpen(next)
    setHole(next && rect ? inside(rect) : undefined)
  }
  return <ContextMenu.Root open={open} onOpenChange={change} onOpenChangeComplete={(next) => { if (!next) onDismiss?.() }}>
    <ContextMenu.Trigger ref={trigger} render={children} {...press?.handlers}
      onTouchEndCapture={press && open ? (event) => event.preventDefault() : undefined} />
    <ContextMenu.Portal>
      <ContextMenu.Backdrop className="fixed inset-0 z-50 data-ending-style:pointer-events-none bg-[oklch(0%_0_0/.12)] backdrop-blur-[10px] pointer-fine:backdrop-blur-none transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 pointer-fine:bg-transparent" style={hole && { clipPath: cutout(hole) }} />
      <ContextMenu.Positioner className="z-50 outline-none" {...!touch && point && { anchor: point }} {...touch && { anchor: trigger, side: 'bottom', align: 'end', sideOffset: 8, collisionPadding: 16, collisionAvoidance: { side: 'flip', align: 'shift', fallbackAxisSide: 'none' } }}>
        <ContextMenu.Popup className={cn(menuPopupClass, 'min-w-[min(220px,var(--available-width))] phone:rounded-xl phone:animate-fade pointer-coarse:p-0 pointer-coarse:[&>[role^=menuitem]]:rounded-none pointer-coarse:[&>[role^=menuitem]+[role^=menuitem]]:shadow-[inset_0_1px_0_var(--hair)] pointer-coarse:[&>[role^=menuitem]:has(svg):not(:has([data-check]))]:flex-row-reverse pointer-coarse:[&>[role^=menuitem]:has(svg):not(:has([data-check]))]:justify-between')}>{menu}</ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  </ContextMenu.Root>
}

let pressedOn = ''
if (typeof window !== 'undefined') addEventListener('pointerdown', () => { pressedOn = withoutBase(location.pathname) }, true)

const GUTTER = 16

function inside(rect: DOMRect): DOMRect {
  const left = Math.max(rect.left, GUTTER)
  const top = Math.max(rect.top, 0)
  return new DOMRect(left, top, Math.min(rect.right, innerWidth - GUTTER) - left, Math.min(rect.bottom, innerHeight) - top)
}

function cutout(rect: DOMRect): string {
  const { left: x, top: y, width: w, height: h } = rect
  const r = Math.min(12, w / 2, h / 2)
  return `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0Z M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z")`
}

export function MenuCard({ label, row = false, className, children }: { label: string; row?: boolean; className?: string; children: ReactNode }) {
  return <DropdownMenuContent aria-label={label} align={row ? 'end' : 'start'} anchored={row} className={cn(row ? ROW_MENU : fieldMenuClass, className)}>{children}</DropdownMenuContent>
}

export function Choice({ icon, name, detail, selected = false, disabled, onClick }: { icon?: ReactNode; name: string; detail?: string; selected?: boolean; disabled?: boolean; onClick?: () => void }) {
  return <DropdownMenuItem disabled={disabled} onClick={onClick} className="gap-2">
    {icon && <span className="grid size-4 shrink-0 place-items-center pointer-coarse:order-last">{icon}</span>}
    <span className="min-w-0 flex-1 truncate">{name}</span>
    {detail && <span className="shrink-0 pl-2 text-xs text-mute">{detail}</span>}
    <MenuCheck on={selected} />
  </DropdownMenuItem>
}
