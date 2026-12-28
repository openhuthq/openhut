import { PHONE, useMedia } from '@/lib/media'
import type { CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { Alert02Icon, CheckmarkCircle02Icon, InformationCircleIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { useLook } from '@/lib/theme'

const ICONS: ToasterProps['icons'] = {
  success: <I icon={CheckmarkCircle02Icon} size={20} className="text-pass" />,
  error: <I icon={Alert02Icon} size={20} className="text-fail" />,
  warning: <I icon={Alert02Icon} size={20} className="text-wait" />,
  info: <I icon={InformationCircleIcon} size={20} className="text-hue-slate" />,
}

export function Toaster(props: ToasterProps) {
  const phone = useMedia(PHONE)
  return <div data-toasts className="contents"><Sonner theme={useLook()} position="top-center" mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 8px)', left: '0px', right: '0px' }} duration={phone ? 2500 : undefined} swipeDirections={['top', 'right']} className="toaster group phone:pointer-events-none phone:!inset-x-0 phone:!w-full phone:!transform-none" icons={ICONS} style={{ '--normal-bg': 'var(--card)', '--normal-text': 'var(--ink)', '--normal-border': 'var(--hair)', '--border-radius': 'var(--radius)', '--width': '420px' } as CSSProperties} toastOptions={{ classNames: { toast: '!inset-x-0 !mx-auto !w-fit !max-w-full phone:!max-w-[calc(100vw-32px)] !min-h-0 !items-center !gap-2.5 !px-3.5 !py-2.5 !shadow-pop phone:!px-4 phone:!py-2 phone:!rounded-2xl phone:!pointer-events-auto', content: '!min-w-0 !flex-1 [&_[data-title]]:[overflow-wrap:anywhere]', icon: '!m-0 [&_svg]:!m-0 !size-5 !shrink-0 !items-center !justify-center', description: '!text-mute', actionButton: '!m-0 !h-7 !rounded-lg !bg-soft !px-2.5 !text-caption !font-medium !text-ink phone:!h-11 phone:!bg-transparent phone:!px-1 phone:!text-base phone:!text-action', cancelButton: '!m-0 !h-7 !rounded-lg !bg-transparent !px-2.5 !text-caption !font-medium !text-mute' } }} {...props} /></div>
}
