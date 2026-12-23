import { PHONE, useMedia } from '@/lib/media'
import type { CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { Alert02Icon, CheckmarkCircle02Icon, InformationCircleIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { useLook } from '@/lib/theme'

const ICONS: ToasterProps['icons'] = {
  success: <I icon={CheckmarkCircle02Icon} size={20} className="text-hue-green" />,
  error: <I icon={Alert02Icon} size={20} className="text-fail" />,
  warning: <I icon={Alert02Icon} size={20} className="text-hue-amber" />,
  info: <I icon={InformationCircleIcon} size={20} className="text-hue-slate" />,
  loading: <Spinner className="size-5" />,
}

export function Toaster(props: ToasterProps) {
  const phone = useMedia(PHONE)
  return <div data-toasts className="contents"><Sonner theme={useLook()} position={phone ? 'top-center' : 'bottom-right'} mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 8px)', left: '0px', right: '0px' }} duration={phone ? 2500 : undefined} swipeDirections={[phone ? 'top' : 'bottom', 'right']} className="toaster group phone:pointer-events-none phone:!inset-x-0 phone:!w-full phone:!transform-none" icons={ICONS} style={{ '--normal-bg': 'var(--card)', '--normal-text': 'var(--ink)', '--normal-border': 'var(--hair)', '--border-radius': 'var(--radius)' } as CSSProperties} toastOptions={{ classNames: { toast: 'phone:!inset-x-0 phone:!mx-auto phone:!w-fit phone:!max-w-[calc(100vw-32px)] phone:!min-w-0 phone:!min-h-0 phone:!px-4 phone:!py-2 phone:!rounded-2xl phone:!gap-2 phone:[&_[data-icon]]:!m-0 phone:[&_[data-icon]]:!size-[18px] phone:!pointer-events-auto !flex-wrap !items-center !gap-x-3 [&_[data-button]~[data-button]]:!ml-1.5 phone:!flex-nowrap', content: '!grow !basis-[calc(100%-44px)] phone:!min-w-0 phone:!basis-auto [&_[data-title]]:[overflow-wrap:anywhere]', icon: '!m-0 [&_svg]:!m-0 !size-8 phone:!size-5 !shrink-0 !items-center !justify-center', description: '!text-mute', actionButton: '!mt-1 phone:!mt-0 phone:!h-11 !h-7 !rounded-full !bg-ink !px-3 !text-card phone:!bg-transparent phone:!px-1 phone:!text-base phone:!font-semibold phone:!text-hue-blue', cancelButton: '!mt-1 phone:!mt-0 !h-7 !rounded-full !bg-soft !px-3 !text-body' } }} {...props} /></div>
}
