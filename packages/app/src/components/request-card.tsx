import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ArrowRight01Icon, CancelCircleIcon, CheckmarkCircle02Icon, Clock01Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { askFields, askTitle } from '@openhut/common/asks/words.ts'
import { AskActions, type Words } from '@/components/ask-actions'
import { CardBody, CardHead, ChatCard, FieldRow, Fields } from '@/components/chat-card'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/ui/icon'
import { mayAnswer, outcomeOf, waitingFor, type AskIcon } from '@/lib/asks'
import { HoldAnswer, useAnswer } from '@/db/asks'
import { usePersonName } from '@/db/people'
import { Button, Press } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Md } from '@/components/markdown'
import { shortDate } from '@/lib/format'
import { useEasedHeight } from '@/lib/motion'
import { cn } from '@/lib/utils'

export const ChatAskIcon = createContext<AskIcon | undefined>(undefined)

const NEW_MS = 10_000
const entered = new Set<string>()

// The chat drops rows out of view and draws them again, so a card remembers that it already came in.
export function useEntry({ id, createdAt }: Pick<Ask, 'id' | 'createdAt'>): boolean {
  const [enters] = useState(() => !entered.has(id) && Date.now() - Date.parse(createdAt) < NEW_MS)
  useEffect(() => { entered.add(id) }, [id])
  return enters
}

export function RequestCard({ bot, change, title = askTitle(change), description = change.description, error, actions, after, words, no, outcome = outcomeOf(change), children }: {
  bot: Bot; change: Ask; title?: ReactNode; description?: ReactNode; error?: string; actions?: ReactNode; after?: ReactNode; words?: Words | false; no?: string; outcome?: string; children?: ReactNode
}) {
  const Icon = useContext(ChatAskIcon)
  const nameOf = usePersonName()
  const why = typeof description === 'string' ? <Md text={description} className="said" /> : description
  const hold = useContext(HoldAnswer)
  const declining = useAnswer(bot.id)
  const decline = (note?: string) => declining.mutate({ id: change.id, verb: 'declines', body: { note }, said: note ?? no })
  const problem = error ?? declining.error?.message
  const body = outcome && !after ? null : children
  const box = useEasedHeight<HTMLDivElement>(`${!!outcome} ${!!problem} ${!!body}`)
  const enters = useEntry(change)
  const [waited] = useState(change.status === 'open')
  if (hold) return <div className="flex min-w-0 flex-col gap-3 text-base">
    {why && <span className={cn('flex min-w-0 items-start gap-2', words ? 'text-body' : 'text-mute')}>{Icon && <span className="grid h-lh shrink-0 place-items-center"><Icon ask={change} /></span>}<span className="min-w-0 [overflow-wrap:anywhere]">{why}</span></span>}
    {children}
    <div><AskActions bot={bot} ask={change} words={words} no={no} onDecline={decline}>{actions}</AskActions></div>
    <ErrorNote className="p-0" message={problem} />
  </div>
  const asked = words && !outcome && why
  return <ChatCard ref={box} data-ask className={enters ? 'animate-grow' : undefined}>
    <CardHead icon={change.kind !== 'send_card' && Icon && <Icon ask={change} />} title={typeof title === 'string' ? <Md text={title} inline /> : title}
      status={outcome ? <Outcome ask={change} text={outcome} fresh={waited} /> : !asked && why && <span className="text-caption">{why}</span>} aside={outcome && after} />
    {(asked || body) && <CardBody>
      {asked && <div className="text-ink [overflow-wrap:anywhere]">{why}</div>}
      {body}
    </CardBody>}
    {!outcome && <div className="px-4 pb-4">{mayAnswer({ bot, ask: change }) ? <AskActions bot={bot} ask={change} words={words} no={no} onDecline={decline}>{actions}</AskActions> : <span className="text-caption text-mute">{waitingFor({ bot, ask: change, nameOf })}</span>}</div>}
    <CardBody><ErrorNote className="p-0" message={problem} /></CardBody>
  </ChatCard>
}

function Outcome({ ask, text, fresh }: { ask: Ask; text: string; fresh: boolean }) {
  const at = ask.answeredAt ? new Date(ask.answeredAt) : new Date()
  const when = at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : shortDate.format(at)
  return <span className="line-clamp-3"><I icon={MARKS[ask.status]} size={13} className={cn('mr-1 inline align-[-2px]', ask.status === 'done' && 'text-pass', ask.status === 'done' && fresh && 'animate-pop')} />{text} · {when}</span>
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
    <span className={cn('flex w-full items-baseline gap-2 text-sm font-medium', danger && 'text-fail')}><span className="min-w-0 flex-1">{label}</span>{recommended && <span className="shrink-0 text-xs font-normal text-mute">Recommended</span>}</span>
    {hint && <span className="text-caption font-normal text-mute">{hint}</span>}
  </>
}

export function AskFields({ ask }: { ask: Ask }) {
  const fields = askFields(ask)
  if (!fields.length) return null
  return <Fields>{fields.map(([label, value]) => <FieldRow key={label} label={label}><div className="max-h-48 overflow-y-auto whitespace-pre-wrap">{value}</div></FieldRow>)}</Fields>
}

const MARKS = { done: CheckmarkCircle02Icon, declined: CancelCircleIcon, expired: Clock01Icon, undone: Undo02Icon, open: CheckmarkCircle02Icon }

export function Details({ label = 'Details', open, children }: { label?: string; open?: boolean; children: ReactNode }) {
  return <Collapsible defaultOpen={open} className="flex flex-col gap-2 text-caption">
    <CollapsibleTrigger className="group/details inline-flex w-fit cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-0 py-0.5 text-mute hover:text-ink phone:-my-2.5 phone:min-h-11 phone:w-full">{label}<I icon={ArrowRight01Icon} size={14} className="[transition:transform_.15s] group-data-panel-open/details:rotate-90" /></CollapsibleTrigger>
    <CollapsibleContent><div className="flex flex-col gap-1.5 text-caption text-body [overflow-wrap:anywhere]">{children}</div></CollapsibleContent>
  </Collapsible>
}
