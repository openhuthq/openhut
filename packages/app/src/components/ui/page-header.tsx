import type { ComponentProps, ComponentType, ReactNode, Ref } from 'react'
import { ArrowLeft01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

type PageHeaderProps = {
  title: ReactNode
  leading?: ReactNode
  actions?: ReactNode
  trailing?: ReactNode
  as?: 'h1' | 'h2' | 'div' | ComponentType<{ className: string; children: ReactNode; ref?: Ref<HTMLHeadingElement>; tabIndex?: number }>
  headingRef?: Ref<HTMLHeadingElement>
  className?: string
}

// The page owns safe insets. Dialogs pass DialogTitle to keep Base UI's label and focus target.
export function PageHeader({ title, leading, actions, trailing, as: Heading = 'h2', headingRef, className }: PageHeaderProps) {
  return <header data-page-header className={cn(
    'mb-2 flex min-h-11 shrink-0 items-center gap-2 px-4',
    leading && 'phone:grid phone:grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)]',
    className,
  )}>
    {leading && <div data-leading className="flex shrink-0 items-center phone:col-start-1 phone:self-start">{leading}</div>}
    {title != null && <Heading ref={headingRef} tabIndex={headingRef ? -1 : undefined} className={cn(
      'm-0 min-w-0 flex-1 phone:col-start-2 text-base/[22px] font-medium wrap-anywhere phone:text-center phone:text-[17px]/[22px] phone:font-semibold',
      'phone:max-h-[max(44px,calc((100dvh-var(--kb,0px))*.35))] phone:overflow-y-auto',
      typeof title !== 'string' && 'flex items-center gap-2 phone:justify-center',
    )}>{title}</Heading>}
    {actions && <div data-actions className="ml-auto flex min-w-0 max-w-1/2 phone:col-start-3 phone:max-w-none flex-wrap items-center justify-end gap-2 empty:hidden [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:wrap-anywhere phone:[&>button]:min-h-11 phone:[&>button]:min-w-11">{actions}</div>}
    {trailing}
  </header>
}

// Every full screen's title sits on the same spot, so moving between screens never moves it.
export function ScreenHeader({ title, count, actions }: { title: string; count?: number; actions?: ReactNode }) {
  return <PageHeader as="h1" actions={actions} className="mx-auto mt-[46px] mb-6 w-full max-w-[784px] px-8 select-none"
    title={<><span className="text-2xl font-semibold">{title}</span>{!!count && <span className="text-2xl font-normal text-mute tabular-nums">{count}</span>}</>} />
}

export function PageAction(props: ComponentProps<typeof Button>) {
  return <Button {...props} {...useMedia(PHONE) ? { variant: 'action' } : { size: 'sm' }} />
}

export function DesktopNav({ onClick, back, label }: { onClick: () => void; back?: boolean; label?: string }) {
  const name = label ?? (back ? 'Back' : 'Close')
  return <Button variant="ghost" size="icon" data-back={back || undefined} aria-label={name}
    title={name} onClick={onClick}>
    <Icon icon={back ? ArrowLeft01Icon : Cancel01Icon} size={16} />
  </Button>
}
