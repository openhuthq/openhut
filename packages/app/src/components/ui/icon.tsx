import type { IconSvgElement } from '@hugeicons/react'
import { cn } from '@/lib/utils'
import { HugeiconsIcon, type HugeiconsIconProps } from '@hugeicons/react'
import { ICON_STROKE } from '@/components/ui/icon-svg'

export function Icon(props: HugeiconsIconProps) {
  return <HugeiconsIcon strokeWidth={ICON_STROKE} aria-hidden="true" {...props} />
}

export function I({ icon, size = 16, className }: { icon: IconSvgElement; size?: number; className?: string }) {
  return <Icon icon={icon} size={size} className={cn('shrink-0', className)} />
}
