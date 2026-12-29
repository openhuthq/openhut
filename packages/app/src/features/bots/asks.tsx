import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight02Icon, PencilEdit02Icon } from '@hugeicons/core-free-icons'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button, Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { Approve, RequestCard } from '@/components/request-card'
import { changedLines, type AskIcon, type AskView, type DiffLine } from '@/lib/asks'
import { useAnswer } from '@/db/asks'
import { soulOf } from '@openhut/common/bots/soul.ts'
import { Effort, EFFORT_NAMES, splitModelKey } from '@openhut/common/models/provider.ts'
import { useProviders } from '@/db/models'
import { find } from '@/lib/models'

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
  return <div className="flex flex-col overflow-hidden rounded-lg bg-soft font-mono text-xs" data-diff>
    {overflow && <Press className="min-h-8 border-b border-hair px-3 font-sans text-caption font-medium text-ink phone:min-h-11 pointer-coarse:min-h-11" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show full diff'}</Press>}
    <div ref={preview} className={expanded ? undefined : 'max-h-64 overflow-y-auto'}>
      <div>
        {lines.map((line, index) => line.kind === 'gone'
          ? <div key={index} className="flex gap-2.5 bg-fail/8 px-3 py-0.5 text-mute"><span className="text-fail" aria-label="Removed">−</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>
          : <div key={index} className="flex gap-2.5 bg-pass/8 px-3 py-0.5 text-ink"><span className="text-pass" aria-label="Added">+</span><span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span></div>)}
      </div>
    </div>
    {unchanged > 0 && <div className="border-t border-hair px-3 py-1.5 font-sans text-mute">{unchanged === 1 ? '1 unchanged line hidden' : `${unchanged} unchanged lines hidden`}</div>}
  </div>
}

function beforeOf(ask: Ask): { name?: string; instructions?: string; soul?: string } {
  const before = ask.input.before
  return before && typeof before === 'object' ? before as { name?: string; instructions?: string; soul?: string } : {}
}

function verbOf({ status, renamed, instructions, soul, model, effort }: { status: Ask['status']; renamed: boolean; instructions: boolean; soul: boolean; model?: string; effort?: string }): string {
  const did = status === 'done' || status === 'undone'
  const words = did ? ['renamed itself', 'updated its instructions', 'changed its soul', `switched to ${model}`, `set its reasoning to ${effort}`] : ['rename itself', 'update its instructions', 'change its soul', `switch to ${model}`, `set its reasoning to ${effort}`]
  const change = words.filter((_, index) => [renamed, instructions, soul, model, effort][index]).join(' and ')
  if (did) return change
  return `${status === 'open' ? 'wants' : 'wanted'} to ${change}`
}

const SelfChange: AskView = ({ bot, ask }) => {
  const answer = useAnswer(bot.id)
  const before = beforeOf(ask)
  const open = ask.status === 'open'
  const [shown, setShown] = useState(false)
  const name = typeof ask.input.name === 'string' ? ask.input.name : undefined
  const instructions = typeof ask.input.instructions === 'string' ? ask.input.instructions : undefined
  const soul = typeof ask.input.soul === 'string' ? ask.input.soul : undefined
  const effort = Effort.safeParse(ask.input.effort).data
  const key = typeof ask.input.model === 'string' ? ask.input.model : undefined
  const providers = useProviders({ enabled: !!key }).data
  const model = key && (find({ providers, key }).model?.name ?? splitModelKey(key)?.model)
  const oldName = open ? bot.name : before.name
  const pick = (verb: 'approvals' | 'declines' | 'undos') => answer.mutate({ id: ask.id, verb, body: {} })
  const diffs = [
    ...instructions === undefined ? [] : [changedLines({ before: open ? bot.instructions : before.instructions ?? '', after: instructions })],
    ...soul === undefined ? [] : [changedLines({ before: soulOf(open ? bot.soul : before.soul), after: soulOf(soul) })],
  ].filter(({ removed, added }) => removed + added > 0)
  return <RequestCard bot={bot} change={ask}
    title={<><b>{bot.name}</b> {verbOf({ status: ask.status, renamed: name !== undefined, instructions: instructions !== undefined, soul: soul !== undefined, model, effort: effort && EFFORT_NAMES[effort] })}</>}
    error={answer.error?.message}
    outcome={ask.status === 'undone' ? 'Undone, back to how it was' : undefined}
    after={ask.status === 'done' && <>
      {(diffs.length > 0 || name !== undefined) && <Button size="xs" variant="quiet" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Changes'}</Button>}
      {bot.canEdit && <Button size="xs" variant="quiet" className="-mr-1.5" disabled={answer.isPending} onClick={() => pick('undos')}>Undo</Button>}
    </>}
    actions={<Approve disabled={answer.isPending} onClick={() => pick('approvals')} />}>
    {(open || shown) && <>
      {name !== undefined && <NameChange from={oldName} to={name} />}
      {diffs.map(({ lines, unchanged }, index) => <Diff key={index} lines={lines} unchanged={unchanged} />)}
    </>}
  </RequestCard>
}

function NameChange({ from, to }: { from?: string; to: string }) {
  return <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-caption [overflow-wrap:anywhere]">
    {from && <><span className="text-mute">{from}</span><I icon={ArrowRight02Icon} size={14} className="shrink-0 text-mute-2" /></>}
    <span className="font-medium text-ink">{to}</span>
  </span>
}

const Pencil: AskIcon = () => <I icon={PencilEdit02Icon} size={18} />

export const icons = { update_self: Pencil }
export const cards = { update_self: SelfChange }
