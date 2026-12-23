import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight02Icon, PencilEdit02Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { Approve, RequestCard, type Decided } from '@/components/request-card'
import { changedLines, type AskExtra, type AskIcon, type DiffLine } from '@/lib/asks'
import { ago } from '@/lib/format'
import { useAnswer } from '@/db/asks'
import { soulOf } from '@openhut/common/bots/soul.ts'

const DECIDED: Partial<Record<Ask['status'], Decided>> = {
  done: { label: 'Applied', tone: 'success' },
}

const PENCIL = { icon: PencilEdit02Icon, hue: 'text-hue-blue' }

function Diff({ lines, unchanged }: { lines: DiffLine[]; unchanged: number }) {
  const preview = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const box = preview.current
    if (!box || expanded) return
    const measure = () => setOverflow(box.scrollHeight > box.clientHeight)
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(box.firstElementChild!)
    measure()
    return () => observer.disconnect()
  }, [expanded])
  return <div className="flex flex-col overflow-hidden rounded-[10px] bg-canvas font-mono text-xs" data-diff>
    {overflow && <Press className="min-h-8 border-b border-hair px-3 font-sans text-caption font-medium text-ink phone:min-h-11 pointer-coarse:min-h-11" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show full diff'}</Press>}
    <div ref={preview} className={expanded ? undefined : 'max-h-64 overflow-y-auto'}>
      <div>
        {lines.map((line, index) => line.kind === 'gone'
          ? <div key={index} className="flex gap-2.5 bg-tone-red-subtle/60 px-3 py-0.5 text-mute"><span className="text-tone-red" aria-label="Removed">−</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>
          : <div key={index} className="flex gap-2.5 bg-tone-green-subtle/60 px-3 py-0.5 text-ink"><span className="text-tone-green" aria-label="Added">+</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>)}
      </div>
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

const SelfChange: AskExtra = ({ bot, ask }) => {
  const answer = useAnswer(bot.id)
  const before = beforeOf(ask)
  const open = ask.status === 'open'
  const [shown, setShown] = useState(open)
  const name = typeof ask.input.name === 'string' ? ask.input.name : undefined
  const instructions = typeof ask.input.instructions === 'string' ? ask.input.instructions : undefined
  const soul = typeof ask.input.soul === 'string' ? ask.input.soul : undefined
  const oldName = open ? bot.name : before.name
  const pick = (verb: 'approvals' | 'declines' | 'undos') => answer.mutate({ id: ask.id, verb, body: {} })
  if (ask.status === 'undone') return <div data-ask className="flex max-w-[560px] min-w-0 items-center gap-2 text-caption">
    <I icon={Undo02Icon} size={14} className="shrink-0 text-mute" />
    <span className="min-w-0 text-mute">You undid {bot.name}’s {soul !== undefined ? 'soul' : instructions === undefined ? 'name' : 'instruction'} change. It’s back to how it was.</span>
  </div>
  const diff = soul !== undefined ? changedLines({ before: soulOf(open ? bot.soul : before.soul), after: soulOf(soul) }) : instructions === undefined ? undefined : changedLines({ before: open ? bot.instructions : before.instructions ?? '', after: instructions })
  const count = diff ? diff.removed + diff.added : 0
  const toggle = diff && count > 0 && <ChangesToggle count={count} shown={shown} onToggle={() => setShown(!shown)} />
  const tally = diff && count > 0 && <Tally removed={diff.removed} added={diff.added} />
  return <RequestCard bot={bot} change={ask} action={PENCIL} aside={ago(ask.createdAt)}
    title={<><b>{bot.name}</b> {verbOf({ status: ask.status, renamed: name !== undefined, instructions: instructions !== undefined, soul: soul !== undefined })}</>}
    description={<>“{ask.description}”</>} error={answer.error?.message} decided={DECIDED[ask.status]}
    after={<>{tally}{toggle}{ask.status === 'done' && bot.canEdit && <Button size="xs" variant="quiet" className="-mr-1.5 ml-auto" disabled={answer.isPending} onClick={() => pick('undos')}>Undo</Button>}</>}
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
  return <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-caption [overflow-wrap:anywhere]">
    {from && <><span className="text-mute">{from}</span><I icon={ArrowRight02Icon} size={14} className="shrink-0 text-mute-2" /></>}
    <span className="font-medium text-ink">{to}</span>
  </span>
}

function Tally({ removed, added }: { removed: number; added: number }) {
  return <span className="font-mono text-xs whitespace-nowrap"><span className="text-tone-red">−{removed}</span> <span className="text-tone-green">+{added}</span></span>
}

function ChangesToggle({ count, shown, onToggle }: { count: number; shown: boolean; onToggle: () => void }) {
  return <Button size="xs" variant="quiet" aria-expanded={shown} onClick={onToggle}>{shown ? 'Hide changes' : `Show ${count === 1 ? '1 change' : `${count} changes`}`}</Button>
}

const Pencil: AskIcon = () => <I icon={PencilEdit02Icon} size={20} />

export const icons = { update_self: Pencil }
export const cards = { update_self: SelfChange }
