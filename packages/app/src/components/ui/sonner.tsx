import { PHONE, useMedia } from '@/lib/media'
import { useEffect, type CSSProperties } from 'react'
import { Toaster as Sonner, toast, type ToasterProps } from 'sonner'
import { Alert02Icon, CheckmarkCircle02Icon, InformationCircleIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/kit'
import { Spinner } from '@/components/ui/spinner'
import { useLook } from '@/lib/theme'
import { pressedTogether } from '@/lib/taps'

const ICONS: ToasterProps['icons'] = {
  success: <I icon={CheckmarkCircle02Icon} size={20} className="text-hue-green" />,
  error: <I icon={Alert02Icon} size={20} className="text-fail" />,
  warning: <I icon={Alert02Icon} size={20} className="text-hue-amber" />,
  info: <I icon={InformationCircleIcon} size={20} className="text-hue-slate" />,
  loading: <Spinner className="mt-0 size-5" />,
}

const PRESSES = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend', 'click'] as const
const DOCKS = '.composer-dock, footer, [data-slot=dialog-footer], [data-dock]'
const ACTIONS = 'button, a[href], [role=button], input, textarea'
const NEAR_BOTTOM = 160
const SHORT_SHEET = 0.35

export function dockHeight(): number {
  const layers = [...document.querySelectorAll<HTMLElement>('[role=dialog]')]
  const top = layers.at(-1) ?? document.body
  const seen = (selector: string) => [...top.querySelectorAll<HTMLElement>(selector)].filter((each) => top !== document.body || !each.closest('[role=dialog]')).map((each) => each.getBoundingClientRect()).filter((rect) => rect.height > 0 && rect.top < innerHeight)
  const docks = seen(DOCKS)
  if (docks.length || top === document.body) return docks.length ? Math.max(0, innerHeight - Math.min(...docks.map((rect) => rect.top))) : 0
  const sheet = top.getBoundingClientRect()
  if (sheet.top > innerHeight * SHORT_SHEET) return innerHeight - sheet.top + 8
  const near = seen(ACTIONS).filter((rect) => rect.bottom > innerHeight - NEAR_BOTTOM).map((rect) => rect.top)
  return near.length ? innerHeight - Math.max(...near) : 0
}

export function Toaster(props: ToasterProps) {
  const phone = useMedia(PHONE)
  useEffect(() => {
    if (!phone) return
    const place = () => document.documentElement.style.setProperty('--dock', `${dockHeight()}px`)
    const section = document.querySelector('section[aria-label^="Notifications"]')
    if (!section) return
    const watch = new MutationObserver((changes) => { if (changes.some((change) => [...change.addedNodes].some((node) => node instanceof HTMLElement && node.matches('[data-sonner-toast], [data-sonner-toaster]')))) place() })
    watch.observe(section, { childList: true, subtree: true })
    const sheets = new MutationObserver((changes) => {
      const isSheet = (node: Node) => node instanceof HTMLElement && (node.matches('[role=dialog]') || !!node.querySelector('[role=dialog]'))
      if (changes.some((change) => [...change.removedNodes].some(isSheet))) {
        requestAnimationFrame(place)
        setTimeout(place, 400)
      }
      if (!changes.some((change) => [...change.addedNodes].some(isSheet))) return
      for (const each of toast.getToasts()) if (!('action' in each && each.action)) toast.dismiss(each.id)
      requestAnimationFrame(place)
      setTimeout(place, 400)
    })
    sheets.observe(document.body, { childList: true })
    let downOn: Element | null = null
    const keep = (event: Event) => {
      if (event.type === 'pointerdown') downOn = event.target instanceof Element ? event.target.closest('[data-button]') : null
      if (event.type === 'click' && event.target instanceof Element && event.target.closest('[data-sonner-toast] [data-button]') && !pressedTogether({ down: downOn, up: event.target.closest('[data-button]') })) {
        event.stopPropagation()
        event.preventDefault()
        return
      }
      const shown = event.target instanceof Element ? event.target.closest('[data-sonner-toast]') : null
      if (!shown || !document.querySelector('[role=dialog]:not([data-ending-style]):not([data-closed])')) return
      event.stopPropagation()
      if (event.type !== 'click' || !(event.target instanceof Element) || !event.target.closest('[data-button]')) return
      const title = shown.querySelector('[data-title]')?.textContent
      const found = toast.getToasts().find((each) => 'title' in each && each.title === title && 'action' in each && each.action)
      const action = found && 'action' in found ? found.action : undefined
      if (!found || !action || typeof action !== 'object' || !('onClick' in action)) return
      action.onClick(event as unknown as Parameters<typeof action.onClick>[0])
      toast.dismiss(found.id)
    }
    for (const type of PRESSES) window.addEventListener(type, keep, true)
    return () => { watch.disconnect(); sheets.disconnect(); for (const type of PRESSES) window.removeEventListener(type, keep, true) }
  }, [phone])
  return <Sonner theme={useLook()} position={phone ? 'bottom-center' : 'bottom-right'} mobileOffset={{ bottom: 'calc(max(var(--dock, 0px), env(safe-area-inset-bottom) + var(--kb, 0px) + 8px) + 8px)', left: '0px', right: '0px' }} duration={phone ? 2500 : undefined} swipeDirections={['bottom', 'right']} className="toaster group phone:pointer-events-none" icons={ICONS} style={{ '--normal-bg': 'var(--card)', '--normal-text': 'var(--ink)', '--normal-border': 'var(--hair)', '--border-radius': 'var(--radius)' } as CSSProperties} toastOptions={{ classNames: { toast: 'phone:!pointer-events-none phone:[&_[data-button]]:!pointer-events-auto !flex-wrap !items-center !gap-x-3 [&_[data-button]~[data-button]]:!ml-1.5 phone:!flex-nowrap', content: '!grow !basis-[calc(100%-44px)] phone:!min-w-0 phone:!basis-auto [&_[data-title]]:[overflow-wrap:anywhere]', icon: '!m-0 [&_svg]:!m-0 !size-8 phone:!size-5 !shrink-0 !items-center !justify-center', description: '!text-mute', actionButton: '!mt-1 phone:!mt-0 phone:!h-8 !h-7 !rounded-full !bg-ink !px-3 !text-card phone:!bg-transparent phone:!px-1 phone:!text-[15px] phone:!font-semibold phone:!text-hue-blue', cancelButton: '!mt-1 phone:!mt-0 !h-7 !rounded-full !bg-soft !px-3 !text-body' } }} {...props} />
}
