import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight02Icon, PencilEdit02Icon, PlusSignIcon } from '@hugeicons/core-free-icons'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Face } from '@/components/agent-face'
import { I } from '@/components/kit'
import { NotNow, RequestCard, type Decided } from '@/components/request-card'
import { agentPath } from '@/config/paths'
import { agentChangeOf, changedLines, needsQrScan, type AskExtra, type AskIcon, type DiffLine } from '@/lib/asks'
import { ago } from '@/lib/format'
import { useAnswer } from '@/lib/queries/asks'
import { useAgents } from '@/lib/queries/agents'
import { navigate } from '@/lib/router'

const DECIDED: Partial<Record<Ask['status'], Decided>> = {
  done: { label: 'Applied', tone: 'success' },
}

const PENCIL = { icon: PencilEdit02Icon, hue: 'text-hue-blue' }

function Diff({ lines, unchanged }: { lines: DiffLine[]; unchanged: number }) {
  return <div className="flex flex-col overflow-hidden rounded-[10px] bg-canvas font-mono text-[12px]/[1.7]" data-diff>
    <div className="flex max-h-64 flex-col overflow-y-auto">
      {lines.map((line, index) => line.kind === 'gone'
        ? <div key={index} className="flex gap-2.5 bg-tone-red-subtle/60 px-3 py-0.5 text-mute"><span className="text-tone-red" aria-label="Removed">−</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>
        : <div key={index} className="flex gap-2.5 bg-tone-green-subtle/60 px-3 py-0.5 text-ink"><span className="text-tone-green" aria-label="Added">+</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>)}
    </div>
    {unchanged > 0 && <div className="border-t border-hair px-3 py-1.5 font-sans text-mute">{unchanged === 1 ? '1 unchanged line hidden' : `${unchanged} unchanged lines hidden`}</div>}
  </div>
}

function beforeOf(ask: Ask): { name?: string; instructions?: string } {
  const before = ask.input.before
  return before && typeof before === 'object' ? before as { name?: string; instructions?: string } : {}
}

function verbOf({ status, renamed, instructions }: { status: Ask['status']; renamed: boolean; instructions: boolean }): string {
  const words = status === 'done' ? ['renamed itself', 'updated its instructions'] : ['rename itself', 'update its instructions']
  const change = words.filter((_, index) => index === 0 ? renamed : instructions).join(' and ')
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
  const oldName = open ? agent.name : before.name
  const pick = (verb: 'approvals' | 'declines' | 'undos') => answer.mutate({ id: ask.id, verb, body: {} })
  if (ask.status === 'undone') return <div className="flex max-w-[560px] min-w-0 items-center gap-3 rounded-xl bg-sidebar px-4 py-3">
    <span className="shrink-0 opacity-70"><Face agent={agent} size={24} /></span>
    <span className="text-[13px] text-mute">You undid {agent.name}’s {instructions === undefined ? 'name' : 'instruction'} change. It’s back to how it was.</span>
  </div>
  const diff = instructions === undefined ? undefined : changedLines({ before: open ? agent.instructions : before.instructions ?? '', after: instructions })
  const count = diff ? diff.removed + diff.added : 0
  const toggle = diff && count > 0 && <Button type="button" variant="ghost" size="sm" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide changes' : `Show ${count === 1 ? '1 change' : `${count} changes`}`}</Button>
  const tally = diff && count > 0 && <span className="font-mono text-[12px] text-mute"><span className="text-tone-red">−{diff.removed}</span> <span className="text-tone-green">+{diff.added}</span></span>
  return <RequestCard agent={agent} change={ask} icon={<Face agent={agent} size={28} />} action={PENCIL} aside={ago(ask.createdAt)}
    title={<><b>{agent.name}</b> {verbOf({ status: ask.status, renamed: name !== undefined, instructions: instructions !== undefined })}</>}
    description={`“${ask.description}”`} error={answer.error?.message} decided={DECIDED[ask.status]}
    after={<>{toggle}<span className="ml-auto flex items-center gap-3">{tally}{ask.status === 'done' && agent.canEdit && <Button type="button" variant="secondary" size="sm" disabled={answer.isPending} onClick={() => pick('undos')}>Undo</Button>}</span></>}
    actions={<>
      <Button type="button" variant="primary" size="sm" disabled={answer.isPending} onClick={() => pick('approvals')}>Approve</Button>
      <NotNow disabled={answer.isPending} onClick={() => pick('declines')} />
      {toggle}
      <span className="ml-auto">{tally}</span>
    </>}>
    {name !== undefined && <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-[13px]">
      {oldName && <><span className="rounded-lg bg-soft px-2.5 py-1 text-mute">{oldName}</span><I icon={ArrowRight02Icon} size={16} className="text-mute" /></>}
      <span className="rounded-lg bg-tone-green-subtle px-2.5 py-1 text-ink">{name}</span>
    </div>}
    {diff && count > 0 && shown && <Diff lines={diff.lines} unchanged={diff.unchanged} />}
  </RequestCard>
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
  return <RequestCard agent={agent} change={ask} icon={<Face agent={agent} size={28} />} action={creating ? PLUS : PENCIL} aside={ago(ask.createdAt)}
    title={<><b>{agent.name}</b> {verb} {creating ? 'an agent' : <b>{name}</b>}</>}
    description={`“${ask.description}”`} error={answer.error?.message}
    actions={<>
      <Button type="submit" form={formId} variant="primary" size="sm" disabled={answer.isPending}>Approve</Button>
      {!editing && <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>Edit</Button>}
      <NotNow disabled={answer.isPending} onClick={() => answer.mutate({ id: ask.id, verb: 'declines', body: {} })} />
      {diff && count > 0 && !editing && <Button type="button" variant="ghost" size="sm" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide changes' : `Show ${count === 1 ? '1 change' : `${count} changes`}`}</Button>}
    </>}>
    <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] items-start gap-x-4 gap-y-2.5 text-[13px]">
      <Row label="For"><span className="flex h-7 min-w-0 items-center gap-2 text-ink">{target ? <Face agent={target} size={20} /> : <Face agent={face} size={20} />}<span className="truncate">{name}</span>{creating && <span className="rounded-full border border-hair px-1.5 text-[11px]/[16px] text-mute">New</span>}</span></Row>
      {!editing && !creating && change.name !== undefined && <Row label="Name"><span className="flex min-w-0 flex-wrap items-center gap-2">
        {target && <><span className="rounded-lg bg-soft px-2.5 py-1 text-mute">{target.name}</span><I icon={ArrowRight02Icon} size={16} className="text-mute" /></>}
        <span className="rounded-lg bg-tone-green-subtle px-2.5 py-1 text-ink">{change.name}</span>
      </span></Row>}
      {!editing && change.summary !== undefined && <Row label="Job"><span className="block py-1 leading-5 text-ink [overflow-wrap:anywhere]">{change.summary || '—'}</span></Row>}
      {!editing && change.instructions !== undefined && <Row label="Instructions">{creating || !diff
        ? <pre className="m-0 max-h-48 overflow-y-auto rounded-[10px] bg-canvas px-3 py-1 font-mono text-[12px]/[1.7] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{change.instructions}</pre>
        : count === 0 ? <span className="block leading-7 text-mute">No changes</span>
        : <div className="flex flex-col gap-1.5">
          <span className="font-mono text-[12px] leading-7 text-mute"><span className="text-tone-red">−{diff.removed}</span> <span className="text-tone-green">+{diff.added}</span> lines</span>
          {shown && <Diff lines={diff.lines} unchanged={diff.unchanged} />}
        </div>}</Row>}
    </dl>
    {open && <form id={formId} className={editing ? 'flex flex-col gap-2' : 'hidden'} onSubmit={approve}>
      {editing && (creating || change.name !== undefined) && <label className="flex flex-col gap-1 text-[12.5px] text-mute">Name<Input name="name" defaultValue={change.name} maxLength={40} required /></label>}
      {editing && (creating || change.summary !== undefined) && <label className="flex flex-col gap-1 text-[12.5px] text-mute">Job<Input name="summary" defaultValue={change.summary} maxLength={200} /></label>}
      {editing && (creating || change.instructions !== undefined) && <label className="flex flex-col gap-1 text-[12.5px] text-mute">Instructions<Textarea name="instructions" defaultValue={change.instructions} maxLength={20_000} className="min-h-40" /></label>}
    </form>}
  </RequestCard>
}

const ScanQr: AskExtra = ({ agent, ask }) => {
  if (!needsQrScan(ask) || !agent.canEdit) return null
  return <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'whatsapp' }))}>Scan the QR code</Button>
}

const Pencil: AskIcon = () => <I icon={PencilEdit02Icon} size={20} />
const Plus: AskIcon = () => <I icon={PlusSignIcon} size={20} />

export const icons = { update_self: Pencil, update_agent: Pencil, create_agent: Plus }
export const extras = { add_channel: ScanQr }
export const cards = { update_self: SelfChange, create_agent: AgentChange, update_agent: AgentChange }
