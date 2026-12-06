import { useContext, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { AskActions, type Words } from '@/components/ask-actions'
import { ErrorNote } from '@/components/error-note'
import { I } from '@/components/kit'
import { askLine } from '@/lib/asks'
import { Face } from '@/components/agent-face'
import { HoldAnswer } from '@/lib/queries/asks'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

export type Decided = { label: string; tone: 'success' | 'secondary' }
export type Action = { icon: IconSvgElement; hue: string }

const DEFAULT_DECIDED: Record<Ask['status'], Decided | undefined> & { expired: Decided } = {
  open: undefined,
  done: { label: 'Approved', tone: 'success' },
  declined: { label: 'Not approved', tone: 'secondary' },
  expired: { label: 'Expired. No one answered in time.', tone: 'secondary' },
  undone: { label: 'Undone', tone: 'secondary' },
}

export const EXPIRED = DEFAULT_DECIDED.expired

export function RequestCard({ agent, change, icon, action, title, description = change.description, aside, decided = DEFAULT_DECIDED[change.status], error, actions, after, words, children }: {
  agent: Agent; change: Ask; icon: ReactNode; action?: Action; title: ReactNode; description?: ReactNode; aside?: ReactNode; decided?: Decided; error?: string; actions?: ReactNode; after?: ReactNode; words?: Words; children?: ReactNode
}) {
  const pending = change.status === 'open'
  if (useContext(HoldAnswer)) return <div className="flex min-w-0 flex-col gap-3 text-[14.5px]/[1.5] phone:text-[16px]">
    {description && <span className="whitespace-pre-wrap text-mute [overflow-wrap:anywhere]">{description}</span>}
    {children}
    <ErrorNote message={error} />
    <div className="mt-1 first:mt-4"><AskActions agent={agent} ask={change} words={words}>{actions}</AskActions></div>
  </div>
  return <div className="flex max-w-[560px] min-w-0 flex-col gap-3.5 rounded-lg border-[0.5px] border-hair bg-card p-4 shadow-lift">
    <div className="flex min-w-0 items-start gap-3">
      <span className="relative grid size-8 shrink-0 place-items-center">{icon}
        {action && <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-card"><I icon={action.icon} size={13} className={action.hue} /></span>}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[14px]/[20px] font-medium text-ink [&_b]:font-semibold">{title}</span>
        <span className="text-[13px] text-mute">{description}</span>
      </div>
      {aside && <span className="shrink-0 text-[12px]/[20px] whitespace-nowrap text-mute">{aside}</span>}
    </div>
    {children}
    {change.note && <span className="text-[13px] whitespace-pre-wrap text-mute [overflow-wrap:anywhere]">{askLine(change)}</span>}
    {!pending && decided && <div className="flex flex-wrap items-center gap-3"><Outcome decided={decided} />{after}</div>}
    {pending && (agent.canEdit || change.anyone ? words ? <AskActions agent={agent} ask={change} words={words}>{actions}</AskActions> : actions && <div className="flex flex-wrap items-center gap-1">{actions}</div> : <span className="text-[13px] text-mute">Waiting for {agent.name}’s owner.</span>)}
    <ErrorNote message={error} />
  </div>
}

export function NotNow({ disabled, onClick, label = 'Not now', className }: { disabled: boolean; onClick: () => void; label?: string; className?: string }) {
  if (useContext(HoldAnswer)) return null
  return <Button type="button" variant={label === 'Not now' ? 'ghost' : 'secondary'} size="sm" disabled={disabled} onClick={onClick} className={className}>{label}</Button>
}

function Outcome({ decided }: { decided: Decided }) {
  if (decided.tone === 'secondary') return <span className="text-[13px] text-mute">{decided.label}</span>
  return <span className="inline-flex items-center gap-1.5 text-[13px] text-ink"><I icon={CheckmarkCircle02Icon} size={16} className="animate-[pop_.45s_cubic-bezier(.2,.8,.2,1)] text-hue-green" />{decided.label}</span>
}

export function Details({ label = 'Details', open, children }: { label?: string; open?: boolean; children: ReactNode }) {
  return <Collapsible defaultOpen={open} className="flex flex-col gap-2 text-[12.5px]">
    <CollapsibleTrigger className="group/details -ml-1 inline-flex w-fit cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 py-0.5 text-mute hover:text-ink phone:-my-2.5 phone:min-h-11 phone:w-full">{label}<span className="[transition:transform_.15s] group-data-panel-open/details:rotate-90">›</span></CollapsibleTrigger>
    <CollapsibleContent><div className="flex flex-col gap-1.5 pl-1 text-[12.5px]/[1.5] text-body [overflow-wrap:anywhere]">{children}</div></CollapsibleContent>
  </Collapsible>
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3"><span className="text-mute">{label}</span><span className="text-ink">{children}</span></div>
}

export function AppLine({ icon, name, line }: { icon: ReactNode; name: string; line?: string }) {
  return <span className="flex min-w-0 items-center gap-2 text-[13px]">{icon}<span className="min-w-0 truncate"><span className="text-ink">{name}</span>{line && <span className="text-mute"> — {line}</span>}</span></span>
}

export function Quiet({ agent, line }: { agent: Agent; line: string }) {
  return <div className="flex flex-col items-center gap-3 py-8 text-center"><Face agent={agent} size={44} /><p className="m-0 max-w-[300px] text-[13.5px]/[1.5] text-balance text-body">{line}</p></div>
}
