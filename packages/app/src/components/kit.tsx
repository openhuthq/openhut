import { PhoneTitle, SheetClose, useEdgeBack } from '@/components/push-list'
import { createContext, useContext, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'

import type { IconSvgElement } from '@hugeicons/react'
import { Icon } from '@/components/ui/icon'
import { ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon, Clock01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuContent, DropdownMenuItem, FIELD_MENU, MenuCheck, ROW_MENU } from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { Glyph } from '@/components/glyph'
import { Face } from '@/components/agent-face'
import type { BrandName } from '@/components/brand-icons'
import { cn } from '@/lib/utils'

export const InWindow = createContext('')
const FLAT = 'min-[641px]:[&_[data-slot=button]]:rounded-full'

export const GLASS = 'bg-sidebar'
export const HOVER = 'hover:bg-hover'
export const ROW = 'flex h-8 w-full items-center gap-2.5 rounded-md border-0 bg-transparent px-2.5 text-left text-sm font-normal whitespace-nowrap text-ink no-underline hover:bg-hover'
export const ROW_VALUE = 'ml-auto inline-flex min-w-0 items-center gap-1.5 text-sm text-ink'
export const PICKED = 'bg-picked hover:bg-picked'
export const PILL = 'h-7 rounded-full px-3 text-[13px] font-normal phone:h-11 phone:rounded-xl phone:px-3.5'
export const TINT = 'phone:-mr-1 phone:bg-transparent phone:px-1 phone:text-[16px] phone:font-normal phone:text-hue-blue phone:shadow-none phone:not-disabled:hover:bg-transparent'
export const HIT_44 = 'relative phone:after:absolute phone:after:top-1/2 phone:after:left-1/2 phone:after:size-11 phone:after:-translate-1/2'
export const TINY_ICON = 'grid size-7 shrink-0 place-items-center rounded-md border-0 bg-transparent p-0 text-ink hover:bg-hover disabled:opacity-50 relative phone:after:absolute phone:after:top-1/2 phone:after:left-1/2 phone:after:size-11 phone:after:-translate-1/2'
// A split pane's header while it holds tabs: a 44px row with 28px buttons, sized like Capy's.
export const TABS_HEAD = 'h-11 gap-1 border-b-[0.5px] bg-canvas px-2 [&>button]:size-7 [&>button]:rounded-md'
export const ICON_BUTTON = 'grid size-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent p-0 text-body no-underline shadow-none hover:bg-hover hover:text-ink relative phone:after:absolute phone:after:top-1/2 phone:after:left-1/2 phone:after:size-11 phone:after:-translate-1/2'
export const CARD_BUTTON = cn('phone:h-8 phone:px-3', HIT_44)
export const CARD_LINK = cn('inline-flex h-7 shrink-0 items-center rounded-md px-1.5 text-[13px] font-medium whitespace-nowrap text-mute hover:text-ink disabled:opacity-50', HIT_44)
export const HINT = 'm-0 text-[13px]/[18px] text-mute [&_b]:font-medium [&_b]:text-body [&_code]:font-mono [&_code]:text-[12px] [&_code]:text-ink'

export const SOFT_TRIGGER = cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'w-[200px] min-w-0 max-w-full justify-between gap-2 not-disabled:active:scale-100')

export function I({ icon, size = 16, className }: { icon: IconSvgElement; size?: number; className?: string }) {
  return <Icon icon={icon} size={size} className={cn('shrink-0', className)} />
}

const TONE = {
  on: 'bg-pass',
  wait: 'animate-[blinkdot_1s_infinite] bg-amber',
  bad: 'bg-fail',
  off: 'bg-mute-2',
  unread: 'bg-unread',
}

export type Tone = keyof typeof TONE

const DOT_SIZE = { 6: 'size-1.5', 8: 'size-2', 12: 'size-3' }

export function Dot({ tone, pulse, size = 6, className, ...props }: ComponentProps<'i'> & { tone: Tone; pulse?: boolean; size?: keyof typeof DOT_SIZE }) {
  return <i {...props} className={cn('block shrink-0 rounded-full', DOT_SIZE[size], TONE[tone], pulse && 'animate-pulse', className)} />
}

export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 text-sm text-ink"><Dot tone={tone} />{children}</span>
}

export function Section({ title, action, flush, children }: { title: string; action?: ReactNode; flush?: boolean; children: ReactNode }) {
  const inWindow = useContext(InWindow) && !flush
  return <div className={cn('flex flex-col', inWindow ? 'gap-2' : 'gap-2.5')}><div className={cn('flex items-center text-base/[22px] font-semibold text-ink', inWindow && 'mb-1 border-b border-hair px-2.5 pb-2.5 phone:border-0 phone:px-3.5 phone:pb-0')}>{title}<span className="ml-auto text-[13px] font-normal">{action}</span></div>{children}</div>
}

export function MenuCard({ label, row = false, className, children }: { label: string; row?: boolean; className?: string; children: ReactNode }) {
  return <DropdownMenuContent aria-label={label} align={row ? 'end' : 'start'} anchored={row} className={cn(row ? ROW_MENU : FIELD_MENU, className)}>{children}</DropdownMenuContent>
}

export function Choice({ icon, name, detail, selected = false, disabled, onClick }: { icon?: ReactNode; name: string; detail?: string; selected?: boolean; disabled?: boolean; onClick?: () => void }) {
  return <DropdownMenuItem disabled={disabled} onClick={onClick} className="gap-2">
    {icon && <span className="grid size-4 shrink-0 place-items-center pointer-coarse:order-last">{icon}</span>}
    <span className="min-w-0 flex-1 truncate">{name}</span>
    {detail && <span className="shrink-0 pl-2 text-xs text-mute">{detail}</span>}
    <MenuCheck on={selected} />
  </DropdownMenuItem>
}

export const SPLIT_DIALOG = 'h-[min(720px,calc(100vh-48px))] w-[min(1080px,calc(100vw-32px))] gap-0 overflow-hidden p-0 phone:h-[calc(100dvh-env(safe-area-inset-top)-10px-var(--kb))] phone:flex-col phone:[&>aside]:max-h-[45%] phone:[&>aside]:w-full phone:[&>aside]:border-r-0 phone:[&>aside]:border-b phone:[&>aside]:border-hair'

export function DialogCard({ onClose, dismissable, className, children }: { onClose: () => void; dismissable?: boolean; className?: string; children: ReactNode }) {
  return <Dialog size="narrow" dismissable={dismissable} onClose={onClose} className={cn('flex flex-col gap-4 rounded-xl p-5', className)}>{children}</Dialog>
}

export const PHONE_TABS = 'phone:mx-4 phone:mt-1 phone:w-auto phone:shrink-0 phone:flex-row phone:gap-5 phone:overflow-x-auto phone:border-b phone:border-hair phone:bg-transparent phone:p-0 phone:pr-8 phone:[mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] phone:[&>[role=tab],&>a]:shrink-0 phone:[&>[role=tab],&>a]:rounded-none phone:[&>[role=tab],&>a]:!bg-transparent phone:[&>[role=tab],&>a]:px-0 phone:[&>[role=tab],&>a]:py-3 phone:[&>[role=tab],&>a]:whitespace-nowrap phone:[&>[role=tab],&>a]:text-base phone:[&>[role=tab],&>a]:text-mute phone:[&>[aria-current=page],&>[aria-selected=true]]:text-ink phone:[&>[aria-current=page],&>[aria-selected=true]]:shadow-[inset_0_-2px_0_var(--ink)] phone:[&_svg]:hidden'

export function AppWindow({ label, back = 'Back', nav, onClose, onEscape, children }: { label: string; back?: string; nav?: ReactNode; onClose: () => void; onEscape?: () => void; children: ReactNode }) {
  return <Dialog size="window" label={label} onClose={onClose} onEscape={onEscape} className="phone:flex-col phone:bg-sidebar">
    <InWindow value={back}><SheetClose value={onClose}>
      {nav}
      <section aria-label={label} className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col text-sm phone:static', FLAT)}>
        <Button variant="ghost" type="button" size="icon" aria-label="Close" title="Close (Esc)" className="absolute top-2.5 right-2.5 z-10 phone:hidden" onClick={onClose}><I icon={Cancel01Icon} size={15} /></Button>
        {children}
      </section>
    </SheetClose></InWindow>
  </Dialog>
}

export function SetupSheet({ brand, icon, title, blurb, eta, safe, error, foot, action, onSubmit, onClose, modal, className, children }: {
  brand: BrandName; icon?: ReactNode; className?: string; title: string; blurb: ReactNode; action?: ReactNode; eta?: string; safe?: ReactNode; error?: string; foot: ReactNode
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void; modal?: boolean; children?: ReactNode
}) {
  const back = useContext(InWindow)
  const inWindow = !!back && !modal
  const page = useRef<HTMLDivElement>(null)
  const [under, setUnder] = useState(false)
  useEdgeBack({ page, onBack: onClose })
  const body = <>
    {inWindow && <div className="hidden pt-4 phone:block"><PhoneTitle back={back} title={title} onBack={onClose} /></div>}
    <div className={cn('flex items-start gap-3.5 px-5 pt-5 pb-4 phone:px-4', inWindow && 'items-center px-8 pt-[26px] pr-14 phone:px-4 phone:pt-0')}>
      {inWindow && <Button variant="ghost" type="button" data-back size="icon-sm" aria-label="Back" title="All connections" className="-ml-2 phone:hidden" onClick={onClose}><I icon={ArrowLeft01Icon} size={16} /></Button>}
      {icon ?? <Glyph name={brand} size={inWindow ? 30 : 28} />}
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex items-center gap-2"><DialogTitle className={inWindow ? 'text-[24px]/[32px] font-semibold phone:sr-only' : 'text-base/[22px] font-medium'}>{title}</DialogTitle>{eta && <span className="inline-flex items-center gap-1 text-xs text-mute-2"><I icon={Clock01Icon} size={12} />{eta}</span>}</div>
        <p className="m-0 text-sm text-body">{blurb}</p>
      </div>
      {action}
      {!inWindow && <Button variant="ghost" type="button" size="icon-sm" aria-label="Close" tabIndex={-1} className="-mt-1 -mr-1" onClick={onClose}><I icon={Cancel01Icon} size={15} /></Button>}
    </div>
    {!children && <div className="flex-1" />}
    {children && <div onScroll={(event) => setUnder(event.currentTarget.scrollTop > 0)} className={cn('flex min-h-0 flex-1 flex-col gap-5 overflow-auto border-t-[0.5px] border-transparent transition-[border-color] px-5 pt-1 pb-5', under && 'border-hair', ' phone:px-4 phone:[&_input]:h-11 phone:[&_input]:text-[16px] phone:pb-10 phone:in-data-keyboard:pb-40', inWindow && 'no-scrollbar fade-b px-8 pb-6 phone:px-4')}>{children}</div>}
    {error && <p role="alert" className="m-0 border-t border-hair bg-[color-mix(in_oklch,var(--fail)_8%,transparent)] px-5 py-2.5 text-[13px] text-ink">{error}</p>}
    <div className={cn('flex items-center gap-3 border-t-[0.5px] border-hair px-5 py-3 [&_button]:text-[13px] phone:flex-col phone:items-stretch phone:px-4 phone:pb-[calc(var(--safe-bottom)+12px)] phone:[&_button]:text-[16px]', inWindow && 'px-8 phone:px-4 phone:[&:not(:has(button:not([data-cancel]),a[href]))]:hidden')}>
      {safe && <span className="min-w-0 flex-1 text-xs text-mute">{safe}</span>}
      <span className={cn('ml-auto flex shrink-0 gap-2 phone:ml-0 phone:flex-col-reverse phone:[&>*]:h-12 phone:[&>*]:w-full phone:[&>*]:justify-center phone:[&>*]:rounded-xl', inWindow && 'phone:[&>[data-cancel]]:hidden')}>{foot}</span>
    </div>
  </>
  const content = onSubmit ? <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>{body}</form> : body
  if (inWindow) return <div ref={page} className="flex min-h-0 flex-1 flex-col">{content}</div>
  return <DialogCard onClose={onClose} className={cn('max-h-[min(640px,calc(100vh-48px))] w-[540px] gap-0 overflow-hidden p-0', className)}>{content}</DialogCard>
}

const DOT = { done: 'bg-success-subtle text-success-foreground', now: 'bg-ink text-card', next: 'bg-soft text-mute-2' }

export function Step({ n, title, state = 'next', tag, children }: { n: number; title: string; state?: keyof typeof DOT; tag?: ReactNode; children?: ReactNode }) {
  return <div className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-3 gap-y-2.5">
    <span className={cn('grid size-[22px] place-items-center rounded-full text-xs font-semibold', DOT[state])}>{state === 'done' ? <I icon={Tick02Icon} size={12} /> : n}</span>
    <span className={cn('flex items-center gap-2 text-sm font-medium', state === 'next' && 'text-mute-2')}>{title}{tag && <span className="text-xs font-normal text-mute">· {tag}</span>}</span>
    {children && <div className="col-start-2 flex flex-col gap-3">{children}</div>}
  </div>
}

export function Busy({ label }: { label: string }) {
  return <Button type="button" disabled><Spinner />{label}</Button>
}

export function Dots() {
  return <span className="inline-flex gap-[3px]">{['', '[animation-delay:.16s]', '[animation-delay:.32s]'].map((delay) => <i key={delay} className={cn('size-[4px] animate-pulse rounded-full bg-ink', delay)} />)}</span>
}

export function Loading() {
  return <p role="status" className="m-0 flex items-center gap-2 p-5 text-sm text-mute"><Spinner />Loading…</p>
}

export function ListNote({ children }: { children: ReactNode }) {
  return <p className="m-0 -mt-1 px-2.5 text-[13px]/[18px] text-mute phone:px-3.5">{children}</p>
}

const SETTINGS_ROW = 'flex min-h-12 w-full items-start gap-x-4 gap-y-2 rounded-lg! phone:rounded-none! border-0 bg-transparent px-2.5 phone:px-3.5 py-[9px] text-left text-ink no-underline'

const TOP = 'flex max-h-[34px] shrink-0 items-center self-stretch'

export function Row({ icon, title, note, href, onClick, disabled, wide, children }: { icon: ReactNode; title: ReactNode; note?: ReactNode; href?: string; onClick?: () => void; disabled?: boolean; wide?: boolean; children?: ReactNode }) {
  const body = <>
    <span className={cn(TOP, 'w-6 justify-center phone:w-7 phone:[&>svg]:size-7 phone:[&>img]:size-7')}>{icon}</span>
    <span className="flex min-w-0 flex-1 flex-col self-center"><span className="truncate text-sm">{title}</span>{note && <span className="text-[13px]/[18px] text-pretty text-mute phone:[text-wrap:wrap]">{note}</span>}</span>
    {children && <span className={cn(TOP, 'gap-2 text-sm phone:max-h-none phone:self-center phone:-my-1.5', wide && 'phone:my-0 phone:basis-full phone:pl-11 phone:[&>*]:flex-1')}>{children}</span>}
  </>
  if (href) return <a href={href} {...href.startsWith('http') && { target: '_blank', rel: 'noreferrer' }} className={cn(SETTINGS_ROW, wide && 'phone:flex-wrap', 'cursor-pointer hover:bg-hover focus-visible:bg-hover')}>{body}</a>
  if (onClick) return <Button type="button" variant="bare" disabled={disabled} className={cn(SETTINGS_ROW, wide && 'phone:flex-wrap', 'not-disabled:hover:bg-hover')} onClick={onClick}>{body}</Button>
  return <div className={cn(SETTINGS_ROW, wide && 'phone:flex-wrap')}>{body}</div>
}

export function Rows({ children }: { children: ReactNode }) {
  return <div className="flex shrink-0 flex-col gap-0.5 empty:hidden phone:gap-0 phone:overflow-hidden phone:rounded-2xl phone:bg-card dark:phone:bg-raised/75 phone:[&>*+*]:relative phone:[&>*+*]:before:absolute phone:[&>*+*]:before:top-0 phone:[&>*+*]:before:right-0 phone:[&>*+*]:before:left-[58px] phone:[&>*+*]:before:h-px phone:[&>*+*]:before:bg-hair phone:[&>*]:rounded-none!">{children}</div>
}

export function Chevron() {
  return <I icon={ArrowRight01Icon} size={16} className="-mr-[5px] text-mute" />
}

export function CardTitle({ children }: { children: ReactNode }) {
  return <DialogTitle className="text-base/[22px] font-medium">{children}</DialogTitle>
}

export function Check({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: () => void; children: ReactNode }) {
  return <label className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1.5 phone:min-h-14 phone:gap-3 phone:rounded-none phone:px-3.5', disabled ? 'opacity-50' : 'cursor-pointer hover:bg-tint phone:hover:bg-transparent phone:active:bg-tint')}>
    <CheckboxPrimitive.Root checked={checked} disabled={disabled} onCheckedChange={onChange} className="grid size-4 shrink-0 place-items-center rounded-[4px] border border-mid bg-card p-0 data-checked:border-ink data-checked:bg-ink phone:order-last phone:ml-auto phone:size-6 phone:border-0 phone:bg-transparent phone:data-checked:border-0 phone:data-checked:bg-transparent">
      <CheckboxPrimitive.Indicator className="flex text-card phone:text-hue-blue"><I icon={Tick02Icon} size={11} className="phone:size-5" /></CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
    {children}
  </label>
}

export function AgentCheck({ agent, checked, disabled, onChange }: { agent: { id: string; name: string; instructions: string; about: string }; checked: boolean; disabled?: boolean; onChange: () => void }) {
  return <Check checked={checked} disabled={disabled} onChange={onChange}>
    <Face agent={agent} size={28} />
    <span className="grid min-w-0 leading-tight"><span className="text-[13px] font-medium phone:text-[16px] phone:font-normal">{agent.name}</span>{agent.about && <span className="truncate text-xs text-mute phone:text-[13px]">{agent.about}</span>}</span>
  </Check>
}
