import { useIsMutating } from '@tanstack/react-query'
import { createContext, useContext, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { CancelCircleIcon, CheckmarkCircle02Icon, Clock01Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { AskActions, type Words } from '@/components/ask-actions'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { askLine, type AskIcon } from '@/lib/asks'
import { Face } from '@/components/bot-face'
import { HoldAnswer } from '@/db/asks'
import { Button, Press } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Md } from '@/components/markdown'
import { cn } from '@/lib/utils'

export const ChatAskIcon = createContext<AskIcon | undefined>(undefined)

export type Decided = { label: string; tone: 'success' | 'secondary' }
type Action = { icon: IconSvgElement; hue: string }

const DEFAULT_DECIDED: Record<Ask['status'], Decided | undefined> & { expired: Decided } = {
  open: undefined,
  done: { label: 'Approved', tone: 'success' },
  declined: { label: 'Not approved', tone: 'secondary' },
  expired: { label: 'Expired', tone: 'secondary' },
  undone: { label: 'Undone', tone: 'secondary' },
}

export function RequestCard({ bot, change, action, title, description = change.description, aside, decided = DEFAULT_DECIDED[change.status], error, actions, after, words, children }: {
  bot: Bot; change: Ask; action?: Action; title: ReactNode; description?: ReactNode; aside?: ReactNode; decided?: Decided; error?: string; actions?: ReactNode; after?: ReactNode; words?: Words | false; children?: ReactNode
}) {
  const Icon = useContext(ChatAskIcon)
  const pending = change.status === 'open'
  const why = typeof description === 'string' ? <Md text={description} compact /> : description
  const hold = useContext(HoldAnswer)
  const sending = useIsMutating({ mutationKey: ['answer', bot.id], predicate: mutation => (mutation.state.variables as { id?: string } | undefined)?.id === change.id })
  if (sending) return <div data-ask role="status" className="flex min-h-8 items-center gap-2 text-caption text-mute">
    <span className="size-3 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />Sending your answer…
  </div>
  if (hold) return <div className="flex min-w-0 flex-col gap-3 text-base phone:text-[16px]">
    {why && <span className="text-mute [overflow-wrap:anywhere]">{why}</span>}
    {children}
    <ErrorNote message={error} />
    <div className="-mt-1.5 first:mt-4"><AskActions bot={bot} ask={change} words={words}>{actions}</AskActions></div>
  </div>
  if (!pending && decided && !after) return <div data-ask className="flex max-w-[560px] min-w-0 flex-col gap-0.5 text-caption animate-fold">
    <span className="flex min-h-7 min-w-0 items-center gap-2">
      <Mark status={change.status} />
      <span className={cn('min-w-0 truncate [&_b]:font-semibold', change.status === 'done' ? 'font-medium text-ink' : 'text-body')}>{typeof title === 'string' ? <Md text={title} inline /> : title}</span>
      <span className="min-w-0 truncate text-mute">· {change.status === 'done' && change.note ? change.note : decided.label}</span>
    </span>
    {change.note && change.status !== 'done' && <span className="pl-[22px] text-caption whitespace-pre-wrap text-mute [overflow-wrap:anywhere]">{askLine(change)}</span>}
    <ErrorNote message={error} />
  </div>
  const contextual = action ? <I icon={action.icon} size={18} className={action.hue} /> : Icon && <Icon ask={change} />
  return <div data-ask className="flex max-w-[560px] animate-grow min-w-0 flex-col gap-2 overflow-hidden rounded-lg border border-hair bg-card px-3.5 py-3 text-sm">
    <div className="flex flex-col gap-0.5">
    <div className="flex min-w-0 items-start gap-2.5">
      {Icon ? <span className="grid size-5 shrink-0 place-items-center">{contextual}</span> : <span className="relative shrink-0"><Face bot={bot} size={20} />
        {action && <span className="absolute -right-1 -bottom-1 grid size-[15px] place-items-center rounded-full bg-card"><I icon={action.icon} size={11} className={action.hue} /></span>}
      </span>}
      <span className="min-w-0 flex-1 text-sm/[20px] font-medium text-ink [overflow-wrap:anywhere] [&_b]:font-medium">{typeof title === 'string' ? <Md text={title} inline /> : title}</span>
      {aside && <span className="shrink-0 text-xs/[20px] whitespace-nowrap text-mute">{aside}</span>}
    </div>
    {why && <span className={cn('text-caption text-mute [overflow-wrap:anywhere]', !Icon && 'pl-[30px]')}>{why}</span>}
    </div>
    {children}
    {change.note && !pending && change.status !== 'done' && <span className="text-caption whitespace-pre-wrap text-mute [overflow-wrap:anywhere]">{askLine(change)}</span>}
    {!pending && decided && <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-caption"><Outcome decided={change.status === 'done' && change.note ? { label: change.note, tone: 'success' } : decided} />{after}</div>}
    {pending && (bot.canEdit || change.anyone ? <div><AskActions bot={bot} ask={change} words={words}>{actions}</AskActions></div> : <span className="text-caption text-mute">Waiting for {bot.name}’s owner.</span>)}
    <ErrorNote message={error} />
  </div>
}

export function Approve({ label = 'Approve', disabled, onClick, type = 'button', form }: { label?: ReactNode; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit'; form?: string }) {
  return <Button size="xs" data-option type={type} form={form} disabled={disabled} onClick={onClick}>{label}</Button>
}

export function Option({ label, hint, recommended, danger, disabled, busy, onClick, type = 'button', form }: { label: ReactNode; hint?: ReactNode; recommended?: boolean; danger?: boolean; disabled?: boolean; busy?: boolean; onClick?: () => void; type?: 'button' | 'submit'; form?: string }) {
  return <Press data-option type={type} form={form} disabled={disabled || busy} aria-busy={busy} onClick={onClick}
    className="flex min-h-10 w-full min-w-0 flex-col items-start wrap-anywhere phone:min-h-11 gap-0.5 rounded-lg bg-[color-mix(in_oklch,var(--ink)_5%,transparent)] px-3 py-2 text-left text-ink transition-colors not-disabled:hover:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)] focus-visible:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)] disabled:opacity-50">
    <OptionText label={label} hint={hint} recommended={recommended} danger={danger} />
  </Press>
}

function OptionText({ label, hint, recommended, danger }: { label: ReactNode; hint?: ReactNode; recommended?: boolean; danger?: boolean }) {
  return <>
    <span className={cn('flex flex-wrap items-center gap-2 text-sm font-medium phone:text-[16px]', danger && 'text-fail')}>{label}{recommended && <span className="rounded-md bg-[color-mix(in_oklch,var(--hue-blue)_14%,transparent)] px-1.5 text-xs font-medium text-hue-blue">Recommended</span>}</span>
    {hint && <span className="text-caption font-normal text-mute phone:text-base">{hint}</span>}
  </>
}

function Outcome({ decided }: { decided: Decided }) {
  if (decided.tone === 'secondary') return <span className="text-caption text-mute">{decided.label}</span>
  return <span className="inline-flex min-h-7 items-center gap-1.5 text-caption font-medium text-ink"><I icon={CheckmarkCircle02Icon} size={14} className="animate-pop text-hue-green" />{decided.label}</span>
}

const MARKS = { done: CheckmarkCircle02Icon, declined: CancelCircleIcon, expired: Clock01Icon, undone: Undo02Icon, open: CheckmarkCircle02Icon }

function Mark({ status }: { status: Ask['status'] }) {
  return <I icon={MARKS[status]} size={14} className={cn('shrink-0', status === 'done' ? 'text-hue-green animate-pop' : 'text-mute')} />
}

export function Details({ label = 'Details', open, children }: { label?: string; open?: boolean; children: ReactNode }) {
  return <Collapsible defaultOpen={open} className="flex flex-col gap-2 text-caption">
    <CollapsibleTrigger className="group/details -ml-1 inline-flex w-fit cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 py-0.5 text-mute hover:text-ink phone:-my-2.5 phone:min-h-11 phone:w-full">{label}<span className="[transition:transform_.15s] group-data-panel-open/details:rotate-90">›</span></CollapsibleTrigger>
    <CollapsibleContent><div className="flex flex-col gap-1.5 pl-1 text-caption text-body [overflow-wrap:anywhere]">{children}</div></CollapsibleContent>
  </Collapsible>
}

export function Quiet({ bot, line }: { bot: Bot; line: string }) {
  return <div className="flex flex-col items-center gap-3 py-8 text-center"><Face bot={bot} size={44} /><p className="m-0 max-w-[300px] text-sm text-balance text-body">{line}</p></div>
}
