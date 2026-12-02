import { PHONE, useMedia } from '@/lib/media'
import { useEffect, type CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { Alert02Icon, CheckmarkCircle02Icon, InformationCircleIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/kit'
import { Spinner } from '@/components/ui/spinner'
import { useLook } from '@/lib/theme'

const ICONS: ToasterProps['icons'] = {
  success: <I icon={CheckmarkCircle02Icon} size={20} className="text-hue-green" />,
  error: <I icon={Alert02Icon} size={20} className="text-fail" />,
  warning: <I icon={Alert02Icon} size={20} className="text-hue-amber" />,
  info: <I icon={InformationCircleIcon} size={20} className="text-hue-slate" />,
  loading: <Spinner className="mt-0 size-5" />,
}

const DOCKS = '.composer-dock, footer, [data-slot=dialog-footer], [data-dock]'

export function dockHeight(): number {
  const layers = [...document.querySelectorAll<HTMLElement>('[role=dialog]')]
  const top = layers.at(-1) ?? document.body
  const tops = [...top.querySelectorAll<HTMLElement>(DOCKS)].filter((dock) => top !== document.body || !dock.closest('[role=dialog]')).map((dock) => dock.getBoundingClientRect()).filter((rect) => rect.height > 0 && rect.top < innerHeight).map((rect) => rect.top)
  return tops.length ? Math.max(0, innerHeight - Math.min(...tops)) : 0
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
    return () => watch.disconnect()
  }, [phone])
  return <Sonner theme={useLook()} position={phone ? 'bottom-center' : 'bottom-right'} mobileOffset={{ bottom: 'calc(max(var(--dock, 0px), env(safe-area-inset-bottom) + var(--kb, 0px)) + 8px)', left: '0px', right: '0px' }} duration={phone ? 2500 : undefined} swipeDirections={['bottom', 'right']} className="toaster group" icons={ICONS} style={{ '--normal-bg': 'var(--card)', '--normal-text': 'var(--ink)', '--normal-border': 'var(--hair)', '--border-radius': 'var(--radius)' } as CSSProperties} toastOptions={{ classNames: { toast: '!flex-wrap !items-center !gap-x-3 [&_[data-button]~[data-button]]:!ml-1.5 phone:!flex-nowrap', content: '!grow !basis-[calc(100%-44px)] phone:!min-w-0 phone:!basis-auto [&_[data-title]]:truncate', icon: '!m-0 [&_svg]:!m-0 !size-8 phone:!size-5 !shrink-0 !items-center !justify-center', description: '!text-mute', actionButton: '!mt-1 phone:!mt-0 phone:!h-8 !h-7 !rounded-full !bg-ink !px-3 !text-card phone:!bg-transparent phone:!px-1 phone:!text-[15px] phone:!font-semibold phone:!text-hue-blue', cancelButton: '!mt-1 phone:!mt-0 !h-7 !rounded-full !bg-soft !px-3 !text-body' } }} {...props} />
}
