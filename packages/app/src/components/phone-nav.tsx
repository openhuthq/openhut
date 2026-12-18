import type { Ref } from 'react'
import { ArrowLeft01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

// The page owns safe-area padding. The first 44px belong to the controls.
export function PhoneNav({ back = false, label, onClick, className, ref, disabled }: {
  back?: boolean; label?: string; onClick: () => void; className?: string; ref?: Ref<HTMLButtonElement>; disabled?: boolean
}) {
  return <Button ref={ref} type="button" variant="bare" disabled={disabled} data-phone-nav={back ? 'back' : 'close'} data-back={back || undefined}
    aria-label={label ?? (back ? 'Back' : 'Close')} onClick={onClick}
    className={cn('float grid size-11 shrink-0 place-items-center self-start justify-self-start rounded-full bg-card text-ink hover:bg-hover focus-visible:ring-2 focus-visible:ring-action', className)}>
    <Icon icon={back ? ArrowLeft01Icon : Cancel01Icon} size={20} />
  </Button>
}
