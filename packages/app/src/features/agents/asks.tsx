import { useState } from 'react'
import { ArrowRight02Icon, PencilEdit02Icon } from '@hugeicons/core-free-icons'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button } from '@/components/ui/button'
import { Face } from '@/components/agent-face'
import { I } from '@/components/kit'
import { RequestCard, type Decided } from '@/components/request-card'
import { agentPath } from '@/config/paths'
import { changedLines, needsQrScan, type AskExtra, type DiffLine } from '@/lib/asks'
import { ago } from '@/lib/format'
import { useAnswer } from '@/lib/queries/asks'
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
    <span className="text-[13px] text-mute">You undid {agent.name}'s {instructions === undefined ? 'name' : 'instruction'} change. It's back to how it was.</span>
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
      <Button type="button" variant="ghost" size="sm" disabled={answer.isPending} onClick={() => pick('declines')}>Not now</Button>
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

const ScanQr: AskExtra = ({ agent, ask }) => {
  if (!needsQrScan(ask) || !agent.canEdit) return null
  return <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => navigate(agentPath({ agentId: agent.id, dialog: 'whatsapp' }))}>Scan the QR code</Button>
}

export const extras = { add_channel: ScanQr }
export const cards = { update_self: SelfChange }
