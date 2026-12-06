import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Face } from '@/components/agent-face'
import { PersonFace } from '@/components/custom/person-face'
import type { OpenHutAgent } from '@/lib/openhut'
import { useAgents } from '@/lib/queries/agents'
import { useOwner, usePeople } from '@/lib/queries/people'
import { matching, mentionAfter, mentionAt, mentionBefore, ROOM_AFTER, ROOM_BEFORE, taggedPeople } from '@/features/threads/members'
import { cn } from '@/lib/utils'

export type Choice =
  | { kind: 'agent'; id: string; name: string; agent: OpenHutAgent }
  | { kind: 'person'; id: string; name: string; email: string }

export type PickGroup = { label: string; picks: Choice[] }

const LIMIT = 6

export function limitGroups(groups: PickGroup[], limit = LIMIT): PickGroup[] {
  let left = limit
  return groups.map((group) => {
    const picks = group.picks.slice(0, left)
    left -= picks.length
    return { ...group, picks }
  }).filter((group) => group.picks.length > 0)
}

export function useMentionGroups({ query, members, people = true, skip = [] }: { query: string | null; members: string[]; people?: boolean; skip?: string[] }): PickGroup[] {
  const agents = useAgents().data ?? []
  const team = usePeople().data ?? []
  const me = useOwner()
  if (query === null) return []
  const asPick = (agent: OpenHutAgent): Choice => ({ kind: 'agent', id: agent.id, name: agent.name, agent })
  const found = matching({ agents: agents.filter((agent) => !skip.includes(agent.id)), query })
  const persons = people ? matching({ agents: team.filter((person) => person.email !== me && !skip.includes(person.email)), query }) : []
  return limitGroups([
    { label: 'In this thread', picks: found.filter((agent) => members.includes(agent.id)).map(asPick) },
    { label: members.length ? 'Add to this thread' : 'Agents', picks: found.filter((agent) => !members.includes(agent.id)).map(asPick) },
    { label: 'People', picks: persons.map((person): Choice => ({ kind: 'person', id: person.email, name: person.name, email: person.email })) },
  ])
}

export function PickList({ groups, at, label, onPick, onHover, className, style }: { groups: PickGroup[]; at: number; label: string; onPick: (pick: Choice) => void; onHover: (index: number) => void; className?: string; style?: CSSProperties }) {
  const headed = groups.length > 1
  let index = -1
  return <div role="listbox" aria-label={label} style={style} className={cn('z-20 flex w-[320px] max-w-full flex-col rounded-lg border border-hair bg-card p-1 text-[14px] shadow-menu phone:rounded-2xl phone:border-0 phone:p-1.5 phone:text-[16px] phone:shadow-[0_8px_30px_oklch(0%_0_0/.16)]', className)}>
    {groups.map((group) => <div key={group.label} role="group" aria-label={group.label} className="flex flex-col [&+&]:mt-1.5">
      {headed && <div className="flex h-6 items-center px-2 text-[12px] font-book text-mute">{group.label}</div>}
      {group.picks.map((pick) => {
        index += 1
        const mine = index
        return <Button key={`${pick.kind}:${pick.id}`} type="button" variant="bare" role="option" aria-selected={mine === at}
          className={cn('flex h-8 w-full phone:h-11 items-center justify-start gap-2 rounded-md px-2 text-left font-normal', mine === at && 'bg-tint')}
          onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => { if (matchMedia("(hover: hover)").matches) onHover(mine) }} onClick={() => onPick(pick)}>
          {pick.kind === 'agent' ? <Face agent={pick.agent} size={24} className="-my-1" /> : <PersonFace name={pick.name} email={pick.email} size={20} className="mx-1" />}
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5"><span className="shrink-0 font-book text-ink/85">{pick.name}</span>{pick.kind === 'person' && <span className="min-w-0 truncate text-[12px] font-book text-mute">{pick.email}</span>}{pick.kind === 'agent' && pick.agent.wanted === 'stopped' && <span className="text-[12px] font-book text-mute">Stopped</span>}</span>
        </Button>
      })}
    </div>)}
  </div>
}

type Open = { query: string; start: number; at: number }

export function useMentions({ members, onPicked, below = false }: { members: string[]; onPicked: (box: HTMLTextAreaElement) => void; below?: boolean }) {
  const [open, setOpen] = useState<Open | null>(null)
  const [box, setBox] = useState<HTMLTextAreaElement | null>(null)
  const me = useOwner()
  const team = (usePeople().data ?? []).filter((person) => person.email !== me)
  const everyone = [...(useAgents().data ?? []).map((agent) => ({ id: agent.id, name: agent.name })), ...team.map((person) => ({ id: person.email, name: person.name }))]
  const names = everyone.map((each) => each.name)
  const text = box && open ? box.value.slice(0, open.start) + box.value.slice(box.selectionStart) : ''
  const groups = useMentionGroups({ query: open?.query ?? null, members, skip: everyone.filter((each) => text.includes(`@${each.name}`)).map((each) => each.id) })
  const flat = groups.flatMap((group) => group.picks)
  const pick = (picked: Choice) => {
    if (!box || !open) return
    const caret = box.selectionStart
    const tag = `${ROOM_BEFORE}@${picked.name}${ROOM_AFTER} `
    box.focus()
    box.setSelectionRange(open.start, caret)
    if (!document.execCommand('insertText', false, tag)) {
      box.setRangeText(tag, open.start, caret, 'end')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    }
    setOpen(null)
    onPicked(box)
  }
  const removeMention = (element: HTMLTextAreaElement, forward: boolean): boolean => {
    const caret = element.selectionStart
    if (caret !== element.selectionEnd) return false
    const start = forward ? caret : mentionBefore({ text: element.value, caret, names })
    const end = forward ? mentionAfter({ text: element.value, caret, names }) : caret
    if (start === null || end === null) return false
    element.setSelectionRange(start, end)
    if (!document.execCommand('delete')) {
      element.setRangeText('', start, end, 'end')
      element.dispatchEvent(new Event('input', { bubbles: true }))
    }
    return true
  }
  const watch = (element: HTMLTextAreaElement) => {
    setBox(element)
    const found = mentionAt({ text: element.value, caret: element.selectionStart })
    setOpen(found && { ...found, at: found.query === open?.query ? open.at : 0 })
  }
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.nativeEvent.isComposing
    if (plain && (event.key === 'Backspace' || event.key === 'Delete') && removeMention(event.currentTarget, event.key === 'Delete')) {
      event.preventDefault()
      return true
    }
    if (!open || !flat.length || event.nativeEvent.isComposing) return false
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) setOpen({ ...open, at: (open.at + step + flat.length) % flat.length })
    else if (event.key === 'Enter' || event.key === 'Tab') pick(flat[open.at] ?? flat[0])
    else if (event.key === 'Escape') setOpen(null)
    else return false
    event.preventDefault()
    return true
  }
  const form = box?.closest('form')?.getBoundingClientRect()
  const picker = flat.length > 0 && open && <PickList groups={groups} at={open.at} label="Mention" className={cn('absolute left-0 overflow-y-auto overscroll-contain [&>*]:shrink-0', below ? 'top-full mt-1.5' : 'bottom-full mb-1.5')} style={form && { maxHeight: below ? `calc(100dvh - var(--kb, 0px) - ${form.bottom}px - 12px)` : `calc(${form.top}px - env(safe-area-inset-top) - 72px)` }} onPick={pick} onHover={(at) => setOpen({ ...open, at })} />
  const tagged = (text: string) => taggedPeople({ text, people: team })
  return { picker, watch, keys, close: () => setOpen(null), tagged }
}
