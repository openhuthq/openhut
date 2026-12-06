import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown01Icon, ArrowRight01Icon, Cancel01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { HOVER, I } from '@/components/kit'
import { useMoreBelow } from '@/lib/more-below'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

export const LIST_ROW = 'flex h-9 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] font-normal text-ink no-underline outline-none hover:bg-hover focus-visible:bg-hover phone:h-12 phone:rounded-none phone:px-3.5 phone:text-[16px]'

export function ListDialog({ label, title, count, query, onQuery, tools, onClose, children }: {
  label: string; title: string; count?: string; query: string; onQuery: (query: string) => void; tools?: ReactNode; onClose: () => void; children: ReactNode
}) {
  const phone = useMedia(PHONE)
  const list = useMoreBelow<HTMLDivElement>()
  const search = useRef<HTMLInputElement>(null)
  const step = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [...(event.currentTarget.querySelectorAll<HTMLElement>('[data-row]'))]
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const up = at === 0 ? search.current : rows[at - 1]
    const next = event.key === 'ArrowDown' ? rows[at + 1] : up
    if (!next) return
    event.preventDefault()
    next.focus()
  }
  return <Dialog label={label} onClose={onClose} className="mt-[96px] mb-auto flex h-fit max-h-[min(600px,calc(100vh-128px))] w-[min(600px,calc(100vw-32px))] flex-col rounded-xl border border-hair p-0 phone:bg-sidebar">
    <div className="flex h-14 shrink-0 items-center gap-3 pr-3 pl-5 phone:px-4">
      <h2 className="m-0 flex min-w-0 items-baseline gap-2 text-[16px] font-semibold phone:text-[22px]/[28px]"><span className="truncate">{title}</span>{count && <span className="text-[13px] font-normal text-mute tabular-nums">{count}</span>}</h2>
      <span className="ml-auto flex items-center gap-2">{tools}</span>
      {phone
        ? <Button type="button" variant="bare" className="h-11 px-0 text-[16px] font-semibold text-hue-blue" onClick={onClose}>Done</Button>
        : <Button type="button" variant="bare" aria-label="Close" title="Close" onClick={onClose} className={cn('grid size-8 place-items-center rounded-lg text-mute hover:text-ink', HOVER)}><I icon={Cancel01Icon} size={16} /></Button>}
    </div>
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={step}>
      <label className="relative mx-4 mb-2 shrink-0 phone:mx-4">
        <I icon={Search01Icon} size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
        <input ref={search} data-autofocus={phone ? undefined : ''} type="search" value={query} onChange={(event) => onQuery(event.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`}
          className="h-9 w-full rounded-lg border-0 bg-soft pr-3 pl-8 text-[14px] text-ink outline-none placeholder:text-mute-2 [&::-webkit-search-cancel-button]:hidden" />
      </label>
      <div ref={list.ref} className={cn('no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-3 phone:px-4', list.more && 'fade-b')}>{children}</div>
    </div>
  </Dialog>
}

export function ListGroup({ label, count, collapsed, onToggle, children }: { label: string; count?: number; collapsed?: boolean; onToggle?: () => void; children?: ReactNode }) {
  const head = <>{label}{count !== undefined && <span className="text-mute-2 tabular-nums">{count}</span>}</>
  return <section aria-label={label} className="flex flex-col gap-1 phone:gap-0 [&+&]:mt-2">
    {onToggle
      ? <Button type="button" variant="bare" aria-expanded={!collapsed} onClick={onToggle} className="group/head flex h-7 items-center justify-start gap-1.5 rounded-md px-2.5 text-[12px] font-normal text-mute hover:text-ink">
        {head}<I icon={collapsed ? ArrowRight01Icon : ArrowDown01Icon} size={12} className="opacity-0 transition-opacity group-hover/head:opacity-100" />
      </Button>
      : <h3 className="m-0 flex h-7 items-center gap-1.5 px-2.5 text-[12px] font-normal text-mute">{head}</h3>}
    {!collapsed && children}
  </section>
}

export function ListNote({ children }: { children: ReactNode }) {
  return <p className="m-0 px-2.5 py-3 text-[14px] text-mute">{children}</p>
}
