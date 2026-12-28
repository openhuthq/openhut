import { createContext, useContext, type ReactNode } from 'react'
import { CancelCircleIcon, CheckmarkCircle02Icon, Clock01Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { askFields, askTitle } from '@openhut/common/asks/words.ts'
import { AskActions, type Words } from '@/components/ask-actions'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { mayAnswer, outcomeOf, waitingFor, type AskIcon } from '@/lib/asks'
import { Face } from '@/components/bot-face'
import { HoldAnswer } from '@/db/asks'
import { usePersonName } from '@/db/people'
import { Button, Press } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Md } from '@/components/markdown'
import { cn } from '@/lib/utils'

export const ChatAskIcon = createContext<AskIcon | undefined>(undefined)

export function RequestCard({ bot, change, title = askTitle(change), description = change.description, error, actions, after, words, outcome = outcomeOf(change), children }: {
  bot: Bot; change: Ask; title?: ReactNode; description?: ReactNode; error?: string; actions?: ReactNode; after?: ReactNode; words?: Words | false; outcome?: string; children?: ReactNode
}) {
  const Icon = useContext(ChatAskIcon)
  const nameOf = usePersonName()
  const why = typeof description === 'string' ? <Md text={description} className="said" /> : description
  const hold = useContext(HoldAnswer)
  if (hold) return <div className="flex min-w-0 flex-col gap-3 text-base">
    {why && <span className={cn('flex min-w-0 items-start gap-2', words ? 'text-body' : 'text-mute')}>{Icon && <span className="grid h-lh shrink-0 place-items-center"><Icon ask={change} /></span>}<span className="min-w-0 [overflow-wrap:anywhere]">{why}</span></span>}
    {children}
    <ErrorNote message={error} />
    <div><AskActions bot={bot} ask={change} words={words}>{actions}</AskActions></div>
  </div>
  if (outcome && !after) return <div data-ask className="flex min-w-0 flex-col gap-0.5 py-1 text-caption animate-fold">
    <span className="flex min-w-0 items-start gap-2">
      <span className="grid h-lh shrink-0 place-items-center"><Mark status={change.status} /></span>
      <span className="line-clamp-3 min-w-0 [overflow-wrap:anywhere]">
        <span className={cn('[&_b]:font-semibold', change.status === 'done' ? 'font-medium text-ink' : 'text-body')}>{typeof title === 'string' ? <Md text={title} inline /> : title}</span>
        <span className="text-mute"> · {outcome}</span>
      </span>
    </span>
    <ErrorNote message={error} />
  </div>
  return <div data-ask className="flex max-w-[560px] animate-grow min-w-0 flex-col gap-2 overflow-hidden rounded-lg border border-hair bg-card px-3.5 py-3 text-sm">
    <div className="flex flex-col gap-0.5">
    <div className="flex min-w-0 items-start gap-2.5">
      {Icon ? <span className="grid size-5 shrink-0 place-items-center"><Icon ask={change} /></span> : <Face bot={bot} size={20} />}
      <span className="min-w-0 flex-1 text-sm font-medium text-ink [overflow-wrap:anywhere] [&_b]:font-medium">{typeof title === 'string' ? <Md text={title} inline /> : title}</span>
    </div>
    {why && <span className={cn('pl-[30px] [overflow-wrap:anywhere]', words ? 'text-body' : 'text-caption text-mute')}>{why}</span>}
    </div>
    {children}
    {outcome && <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-caption"><span className="inline-flex min-h-7 items-center gap-1.5 font-medium text-ink"><Mark status={change.status} />{outcome}</span>{after}</div>}
    {!outcome && (mayAnswer({ bot, ask: change }) ? <div><AskActions bot={bot} ask={change} words={words}>{actions}</AskActions></div> : <span className="text-caption text-mute">{waitingFor({ bot, ask: change, nameOf })}.</span>)}
    <ErrorNote message={error} />
  </div>
}

export function Approve({ label = 'Approve', disabled, onClick, type = 'button', form }: { label?: ReactNode; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit'; form?: string }) {
  return <Button size="sm" type={type} form={form} disabled={disabled} onClick={onClick}>{label}</Button>
}

export function Option({ label, hint, recommended, danger, disabled, busy, onClick, type = 'button', form }: { label: ReactNode; hint?: ReactNode; recommended?: boolean; danger?: boolean; disabled?: boolean; busy?: boolean; onClick?: () => void; type?: 'button' | 'submit'; form?: string }) {
  return <Press data-option type={type} form={form} disabled={disabled || busy} aria-busy={busy} onClick={onClick}
    className="flex min-h-10 w-full min-w-0 flex-col items-start justify-center wrap-anywhere phone:min-h-11 gap-0.5 rounded-lg bg-[color-mix(in_oklch,var(--ink)_5%,transparent)] px-3 py-2 text-left text-ink transition-colors not-disabled:hover:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)] focus-visible:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)] disabled:opacity-50">
    <OptionText label={label} hint={hint} recommended={recommended} danger={danger} />
  </Press>
}

function OptionText({ label, hint, recommended, danger }: { label: ReactNode; hint?: ReactNode; recommended?: boolean; danger?: boolean }) {
  return <>
    <span className={cn('flex flex-wrap items-center gap-2 text-sm font-medium phone:text-[16px]', danger && 'text-fail')}>{label}{recommended && <span className="text-xs font-normal text-mute">Recommended</span>}</span>
    {hint && <span className="text-caption font-normal text-mute phone:text-base">{hint}</span>}
  </>
}

export function AskFields({ ask }: { ask: Ask }) {
  const fields = askFields(ask)
  if (!fields.length) return null
  return <dl className="m-0 grid grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-1 text-caption">{fields.map(([label, value]) => <div key={label} className="contents">
    <dt className="text-mute">{label}</dt>
    <dd className="m-0 max-h-48 overflow-y-auto whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{value}</dd>
  </div>)}</dl>
}

const MARKS = { done: CheckmarkCircle02Icon, declined: CancelCircleIcon, expired: Clock01Icon, undone: Undo02Icon, open: CheckmarkCircle02Icon }

function Mark({ status }: { status: Ask['status'] }) {
  return <I icon={MARKS[status]} size={14} className={cn('shrink-0', status === 'done' ? 'text-pass animate-pop' : 'text-mute')} />
}

export function Details({ label = 'Details', open, children }: { label?: string; open?: boolean; children: ReactNode }) {
  return <Collapsible defaultOpen={open} className="flex flex-col gap-2 text-caption">
    <CollapsibleTrigger className="group/details -ml-1 inline-flex w-fit cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 py-0.5 text-mute hover:text-ink phone:-my-2.5 phone:min-h-11 phone:w-full">{label}<span className="[transition:transform_.15s] group-data-panel-open/details:rotate-90">›</span></CollapsibleTrigger>
    <CollapsibleContent><div className="flex flex-col gap-1.5 pl-1 text-caption text-body [overflow-wrap:anywhere]">{children}</div></CollapsibleContent>
  </Collapsible>
}
