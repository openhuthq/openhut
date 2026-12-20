import { PageHeader, DesktopNav } from '@/components/page-header'
import { type KeyboardEvent, type ReactNode } from 'react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog } from '@/components/ui/dialog'
import { PhoneNav } from '@/components/phone-nav'
import { I } from '@/components/kit'
import { useMoreBelow } from '@/lib/more-below'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

export const LIST_ROW = 'flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-normal text-ink no-underline outline-none hover:bg-hover focus-visible:bg-hover phone:h-12 phone:rounded-none phone:px-3.5 phone:text-[16px]'

export function ListDialog({ label, title, icon, count, reserveCount, tools, onClose, children }: {
  label: string; title: string; icon?: ReactNode; count?: string; reserveCount?: boolean; tools?: ReactNode; onClose: () => void; children: ReactNode
}) {
  const phone = useMedia(PHONE)
  const list = useMoreBelow<HTMLDivElement>()
  const step = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [...(event.currentTarget.querySelectorAll<HTMLElement>('[data-row]:not([inert] *)'))]
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const up = rows[at - 1]
    const next = event.key === 'ArrowDown' ? rows[at + 1] : up
    if (!next) return
    event.preventDefault()
    next.focus()
  }
  return <Dialog label={label} size={phone ? 'full' : undefined} onClose={onClose} className="thread-surface mt-[96px] mb-auto flex h-fit max-h-[min(600px,calc(100vh-128px))] w-[min(600px,calc(100vw-32px))] flex-col rounded-xl border border-hair p-0 phone:bg-sidebar!">
    <PageHeader title={<>{icon}<span className="truncate">{title}</span>{(reserveCount || count) && <span className={cn('shrink-0 text-sm font-normal text-mute tabular-nums phone:text-sm', reserveCount && 'min-w-[3ch]')}>{count}</span>}</>}
      leading={phone ? <PhoneNav label={`Close ${label}`} onClick={onClose} /> : undefined}
      trailing={!phone && <DesktopNav onClick={onClose} />}
      actions={tools} className="mt-2 phone:mt-0" />
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={step}>
      <div ref={list.ref} className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-3 phone:px-4', reserveCount && '[overflow-anchor:none]', list.more && 'fade-b')}>{children}</div>
    </div>
  </Dialog>
}

export function ListGroup({ label, icon, count, collapsed, onToggle, action, children }: { label: string; icon: ReactNode; count: number; collapsed: boolean; onToggle: () => void; action?: ReactNode; children: ReactNode }) {
  return <Collapsible render={<section />} aria-label={label} open={!collapsed} onOpenChange={onToggle} className="shrink-0 [&+&]:mt-2">
    <div className="grid grid-cols-[minmax(0,1fr)_auto_44px] items-center">
      <h3 className="col-span-full row-start-1 m-0">
        <CollapsibleTrigger className="flex h-9 w-full items-center gap-2 rounded-md border-0 bg-transparent px-2.5 text-[13px] font-medium text-ink hover:bg-hover focus-visible:underline phone:h-11 phone:px-1 phone:text-[15px]">
          {icon}{label}<span className="text-sm font-normal text-mute phone:text-sm tabular-nums">{count}</span>
          <span className={cn('ml-auto transition-transform duration-200 ease-out', !collapsed && 'rotate-90')}><I icon={ArrowRight01Icon} size={15} /></span>
        </CollapsibleTrigger>
      </h3>
      {action && !collapsed && <div className="relative col-start-2 row-start-1">{action}</div>}
    </div>
    <CollapsibleContent inert={collapsed}>{children}</CollapsibleContent>
  </Collapsible>
}

export function ListNote({ children }: { children: ReactNode }) {
  return <p className="m-0 px-2.5 py-3 text-sm text-mute">{children}</p>
}
