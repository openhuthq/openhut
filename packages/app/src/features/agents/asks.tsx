import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight02Icon, PencilEdit02Icon, PlusSignIcon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Face } from '@/components/agent-face'
import { CARD_LINK, I } from '@/components/kit'
import { Approve, RequestCard, type Decided } from '@/components/request-card'
import { cn } from '@/lib/utils'
import { agentChangeOf, changedLines, type AskExtra, type AskIcon, type DiffLine } from '@/lib/asks'
import { ago } from '@/lib/format'
import { useAnswer } from '@/lib/queries/asks'
import { useAgents } from '@/lib/queries/agents'
import { soulOf } from '@openhut/common/agents/soul.ts'

const DECIDED: Partial<Record<Ask['status'], Decided>> = {
  done: { label: 'Applied', tone: 'success' },
}

const PENCIL = { icon: PencilEdit02Icon, hue: 'text-hue-blue' }

function Diff({ lines, unchanged }: { lines: DiffLine[]; unchanged: number }) {
  return <div className="flex flex-col overflow-hidden rounded-[10px] bg-canvas font-mono text-xs" data-diff>
    <div className="flex max-h-64 flex-col overflow-y-auto">
      {lines.map((line, index) => line.kind === 'gone'
        ? <div key={index} className="flex gap-2.5 bg-tone-red-subtle/60 px-3 py-0.5 text-mute"><span className="text-tone-red" aria-label="Removed">−</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>
        : <div key={index} className="flex gap-2.5 bg-tone-green-subtle/60 px-3 py-0.5 text-ink"><span className="text-tone-green" aria-label="Added">+</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>)}
    </div>
    {unchanged > 0 && <div className="border-t border-hair px-3 py-1.5 font-sans text-mute">{unchanged === 1 ? '1 unchanged line hidden' : `${unchanged} unchanged lines hidden`}</div>}
  </div>
}

function beforeOf(ask: Ask): { name?: string; instructions?: string; soul?: string } {
  const before = ask.input.before
  return before && typeof before === 'object' ? before as { name?: string; instructions?: string; soul?: string } : {}
}

function verbOf({ status, renamed, instructions, soul }: { status: Ask['status']; renamed: boolean; instructions: boolean; soul: boolean }): string {
  const words = status === 'done' ? ['renamed itself', 'updated its instructions', 'changed its soul'] : ['rename itself', 'update its instructions', 'change its soul']
  const change = words.filter((_, index) => [renamed, instructions, soul][index]).join(' and ')
  if (status === 'done') return change
  return `${status === 'open' ? 'wants' : 'wanted'} to ${change}`
}

const SelfChange: AskExtra = ({ agent, ask }) => {
  const answer = useAnswer(agent.id)
  const before = beforeOf(ask)
  const open = ask.status === 'open'
  const [shown, setShown] = useState(open)
  const name = typeof ask.input.name === 'string' ? ask.input.name : undefined
  const instructions = typeof ask.input.instructions === 'string' ? ask.input.instructions : undefined
  const soul = typeof ask.input.soul === 'string' ? ask.input.soul : undefined
  const oldName = open ? agent.name : before.name
  const pick = (verb: 'approvals' | 'declines' | 'undos') => answer.mutate({ id: ask.id, verb, body: {} })
  if (ask.status === 'undone') return <div data-ask className="flex max-w-[560px] min-w-0 items-center gap-2 text-[13px]">
    <I icon={Undo02Icon} size={14} className="shrink-0 text-mute" />
    <span className="min-w-0 text-mute">You undid {agent.name}’s {soul !== undefined ? 'soul' : instructions === undefined ? 'name' : 'instruction'} change. It’s back to how it was.</span>
  </div>
  const diff = soul !== undefined ? changedLines({ before: soulOf(open ? agent.soul : before.soul), after: soulOf(soul) }) : instructions === undefined ? undefined : changedLines({ before: open ? agent.instructions : before.instructions ?? '', after: instructions })
  const count = diff ? diff.removed + diff.added : 0
  const toggle = diff && count > 0 && <ChangesToggle count={count} shown={shown} onToggle={() => setShown(!shown)} />
  const tally = diff && count > 0 && <Tally removed={diff.removed} added={diff.added} />
  return <RequestCard agent={agent} change={ask} action={PENCIL} aside={ago(ask.createdAt)}
    title={<><b>{agent.name}</b> {verbOf({ status: ask.status, renamed: name !== undefined, instructions: instructions !== undefined, soul: soul !== undefined })}</>}
    description={<>“{ask.description}”</>} error={answer.error?.message} decided={DECIDED[ask.status]}
    after={<>{tally}{toggle}{ask.status === 'done' && agent.canEdit && <Button type="button" variant="bare" className={cn(CARD_LINK, '-mr-1.5 ml-auto')} disabled={answer.isPending} onClick={() => pick('undos')}>Undo</Button>}</>}
    actions={<>
      <Approve disabled={answer.isPending} onClick={() => pick('approvals')} />
      {tally && <span className="px-1">{tally}</span>}
      {toggle}
    </>}>
    {name !== undefined && <NameChange from={oldName} to={name} />}
    {diff && count > 0 && shown && <Diff lines={diff.lines} unchanged={diff.unchanged} />}
  </RequestCard>
}

function NameChange({ from, to }: { from?: string; to: string }) {
  return <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px]">
    {from && <><span className="text-mute">{from}</span><I icon={ArrowRight02Icon} size={14} className="shrink-0 text-mute-2" /></>}
    <span className="font-medium text-ink">{to}</span>
  </span>
}

function Tally({ removed, added }: { removed: number; added: number }) {
  return <span className="font-mono text-xs whitespace-nowrap"><span className="text-tone-red">−{removed}</span> <span className="text-tone-green">+{added}</span></span>
}

function ChangesToggle({ count, shown, onToggle }: { count: number; shown: boolean; onToggle: () => void }) {
  return <Button type="button" variant="bare" className={CARD_LINK} aria-expanded={shown} onClick={onToggle}>{shown ? 'Hide changes' : `Show ${count === 1 ? '1 change' : `${count} changes`}`}</Button>
}

const PLUS = { icon: PlusSignIcon, hue: 'text-hue-green' }

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="contents"><dt className="leading-7 text-mute">{label}</dt><dd className="m-0 min-w-0">{children}</dd></div>
}

const AgentChange: AskExtra = ({ agent, ask }) => {
  const answer = useAnswer(agent.id)
  const agents = useAgents().data ?? []
  const [editing, setEditing] = useState(false)
  const [shown, setShown] = useState(false)
  const change = agentChangeOf(ask)
  const open = ask.status === 'open'
  const creating = ask.kind === 'create_agent'
  const target = creating ? undefined : agents.find((each) => each.id === change.agent || each.name.toLowerCase() === change.agent.replace(/^@/, '').toLowerCase())
  const name = target?.name ?? (creating ? change.name ?? '' : change.agent)
  const face = { id: `new-${ask.id}`, instructions: change.instructions ?? '', face: typeof ask.input.face === 'string' ? ask.input.face : null }
  const diff = !creating && change.instructions !== undefined && target ? changedLines({ before: target.instructions, after: change.instructions }) : undefined
  const count = diff ? diff.removed + diff.added : 0
  const approve = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const given = Object.fromEntries((['name', 'summary', 'instructions'] as const).flatMap((key) => form.has(key) ? [[key, String(form.get(key))]] : []))
    answer.mutate({ id: ask.id, verb: 'approvals', body: editing ? { answer: given } : {} })
  }
  const formId = `ask-${ask.id}`
  const verb = creating ? (ask.status === 'done' ? 'created' : 'wants to create') : (ask.status === 'done' ? 'changed' : 'wants to change')
  return <RequestCard agent={agent} change={ask} action={creating ? PLUS : PENCIL} aside={ago(ask.createdAt)}
    title={<><b>{agent.name}</b> {verb} {creating ? 'an agent' : <b>{name}</b>}</>}
    description={<>“{ask.description}”</>} error={answer.error?.message}
    actions={<>
      <Approve type="submit" form={formId} disabled={answer.isPending} />
      {!editing && <Button type="button" variant="bare" className={CARD_LINK} onClick={() => setEditing(true)}>Edit</Button>}
      {diff && count > 0 && !editing && <ChangesToggle count={count} shown={shown} onToggle={() => setShown(!shown)} />}
    </>}>
    <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] items-start gap-x-4 gap-y-1 text-[13px]">
      <Row label="For"><span className="flex h-7 min-w-0 items-center gap-2 text-ink">{target ? <Face agent={target} size={20} /> : <Face agent={face} size={20} />}<span className="truncate">{name}</span>{creating && <span className="rounded-full border border-hair px-1.5 text-xs text-mute">New</span>}</span></Row>
      {!editing && !creating && change.name !== undefined && <Row label="Name"><span className="flex min-h-7 items-center"><NameChange from={target?.name} to={change.name} /></span></Row>}
      {!editing && change.summary !== undefined && <Row label="Job"><span className="block py-1 leading-5 text-ink [overflow-wrap:anywhere]">{change.summary || '—'}</span></Row>}
      {!editing && change.instructions !== undefined && <Row label="Instructions">{creating || !diff
        ? <pre className="m-0 max-h-48 overflow-y-auto rounded-[10px] bg-canvas px-3 py-1 font-mono text-xs whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{change.instructions}</pre>
        : count === 0 ? <span className="block leading-7 text-mute">No changes</span>
        : <div className="flex flex-col gap-1.5">
          <span className="leading-7"><Tally removed={diff.removed} added={diff.added} /> <span className="text-xs text-mute">lines</span></span>
          {shown && <Diff lines={diff.lines} unchanged={diff.unchanged} />}
        </div>}</Row>}
    </dl>
    {open && <form id={formId} className={editing ? 'flex flex-col gap-2' : 'hidden'} onSubmit={approve}>
      {editing && (creating || change.name !== undefined) && <label className="flex flex-col gap-1 text-[13px] text-mute">Name<Input name="name" defaultValue={change.name} maxLength={40} required /></label>}
      {editing && (creating || change.summary !== undefined) && <label className="flex flex-col gap-1 text-[13px] text-mute">Job<Input name="summary" defaultValue={change.summary} maxLength={200} /></label>}
      {editing && (creating || change.instructions !== undefined) && <label className="flex flex-col gap-1 text-[13px] text-mute">Instructions<Textarea name="instructions" defaultValue={change.instructions} maxLength={20_000} className="min-h-40" /></label>}
    </form>}
  </RequestCard>
}

const Pencil: AskIcon = () => <I icon={PencilEdit02Icon} size={20} />
const Plus: AskIcon = () => <I icon={PlusSignIcon} size={20} />

export const icons = { update_self: Pencil, update_agent: Pencil, create_agent: Plus }
export const cards = { update_self: SelfChange, create_agent: AgentChange, update_agent: AgentChange }
