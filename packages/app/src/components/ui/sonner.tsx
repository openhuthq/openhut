import { PHONE, useMedia } from '@/lib/media'
import { useEffect, type CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { Alert02Icon, CheckmarkCircle02Icon, InformationCircleIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { useLook } from '@/lib/theme'
import { pressedTogether } from '@/lib/taps'

const ICONS: ToasterProps['icons'] = {
  success: <I icon={CheckmarkCircle02Icon} size={20} className="text-hue-green" />,
  error: <I icon={Alert02Icon} size={20} className="text-fail" />,
  warning: <I icon={Alert02Icon} size={20} className="text-hue-amber" />,
  info: <I icon={InformationCircleIcon} size={20} className="text-hue-slate" />,
  loading: <Spinner className="size-5" />,
}

const PRESSES = ['pointerdown', 'click'] as const
const DOCKS = '.composer-dock, footer, [data-slot=dialog-footer], [data-dock]'
const ACTIONS = 'button, a[href], [role=button], input, textarea'
const NEAR_BOTTOM = 160
const SHORT_SHEET = 0.35

export function dockHeight(): number {
  const layers = [...document.querySelectorAll<HTMLElement>('[role=dialog], [role=alertdialog]')]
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
    const elements = `[role=dialog], [role=alertdialog], ${DOCKS}`
    const sizes = new ResizeObserver(place)
    let frame = 0
    let timer: ReturnType<typeof setTimeout>
    const update = () => {
      sizes.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      if (!section.querySelector('[data-sonner-toast]')) return
      document.querySelectorAll(elements).forEach((element) => sizes.observe(element))
      frame = requestAnimationFrame(place)
      timer = setTimeout(place, 450)
    }
    const layers = new MutationObserver((changes) => {
      const relevant = (node: Node) => node instanceof Element && (node.matches(elements) || node.querySelector(elements))
      if (changes.some((change) => [...change.addedNodes, ...change.removedNodes].some(relevant))) update()
    })
    const watch = new MutationObserver(() => {
      layers.disconnect()
      if (section.querySelector('[data-sonner-toast]')) layers.observe(document.body, { childList: true, subtree: true })
      update()
    })
    watch.observe(section, { childList: true, subtree: true })
    update()
    let downOn: Element | null = null
    const keep = (event: Event) => {
      if (event.type === 'pointerdown') downOn = event.target instanceof Element ? event.target.closest('[data-button]') : null
      if (event.type === 'click' && event instanceof MouseEvent && event.detail > 0 && event.target instanceof Element && event.target.closest('[data-sonner-toast] [data-button]') && !pressedTogether({ down: downOn, up: event.target.closest('[data-button]') })) {
        event.stopPropagation()
        event.preventDefault()
        return
      }
    }
    for (const type of PRESSES) window.addEventListener(type, keep, true)
    return () => {
      watch.disconnect()
      layers.disconnect()
      sizes.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      for (const type of PRESSES) window.removeEventListener(type, keep, true)
    }
  }, [phone])
  return <div data-toasts className="contents"><Sonner theme={useLook()} position={phone ? 'bottom-center' : 'bottom-right'} mobileOffset={{ bottom: 'calc(max(var(--dock, 0px), env(safe-area-inset-bottom) + var(--kb, 0px) + 8px) + 8px)', left: '0px', right: '0px' }} duration={phone ? 2500 : undefined} swipeDirections={['bottom', 'right']} className="toaster group phone:pointer-events-none phone:!inset-x-0 phone:!w-full phone:!transform-none" icons={ICONS} style={{ '--normal-bg': 'var(--card)', '--normal-text': 'var(--ink)', '--normal-border': 'var(--hair)', '--border-radius': 'var(--radius)' } as CSSProperties} toastOptions={{ classNames: { toast: 'phone:!inset-x-0 phone:!mx-auto phone:!w-fit phone:!max-w-[calc(100vw-32px)] phone:!min-w-0 phone:!min-h-0 phone:!px-4 phone:!py-2 phone:!rounded-2xl phone:!gap-2 phone:[&_[data-icon]]:!m-0 phone:[&_[data-icon]]:!size-[18px] phone:!pointer-events-auto !flex-wrap !items-center !gap-x-3 [&_[data-button]~[data-button]]:!ml-1.5 phone:!flex-nowrap', content: '!grow !basis-[calc(100%-44px)] phone:!min-w-0 phone:!basis-auto [&_[data-title]]:[overflow-wrap:anywhere]', icon: '!m-0 [&_svg]:!m-0 !size-8 phone:!size-5 !shrink-0 !items-center !justify-center', description: '!text-mute', actionButton: '!mt-1 phone:!mt-0 phone:!h-11 !h-7 !rounded-full !bg-ink !px-3 !text-card phone:!bg-transparent phone:!px-1 phone:!text-base phone:!font-semibold phone:!text-hue-blue', cancelButton: '!mt-1 phone:!mt-0 !h-7 !rounded-full !bg-soft !px-3 !text-body' } }} {...props} /></div>
}
