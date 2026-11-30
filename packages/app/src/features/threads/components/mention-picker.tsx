import { useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Face } from '@/components/agent-face'
import { useAgents } from '@/lib/queries/agents'
import { matching, mentionAt } from '@/features/threads/members'
import { cn } from '@/lib/utils'

type Open = { query: string; start: number; at: number }

export function useMentions({ skip, onPicked }: { skip: string; onPicked: (box: HTMLTextAreaElement) => void }) {
  const agents = useAgents().data ?? []
  const [open, setOpen] = useState<Open | null>(null)
  const [box, setBox] = useState<HTMLTextAreaElement | null>(null)
  const shown = open ? matching({ agents: agents.filter((each) => each.id !== skip), query: open.query }).slice(0, 6) : []
  const pick = (name: string) => {
    if (!box || !open) return
    const caret = box.selectionStart
    const value = `${box.value.slice(0, open.start)}@${name} ${box.value.slice(caret)}`
    box.value = value
    const at = open.start + name.length + 2
    box.setSelectionRange(at, at)
    box.focus()
    setOpen(null)
    onPicked(box)
  }
  const watch = (element: HTMLTextAreaElement) => {
    setBox(element)
    const found = mentionAt({ text: element.value, caret: element.selectionStart })
    setOpen(found && { ...found, at: found.query === open?.query ? open.at : 0 })
  }
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || !shown.length || event.nativeEvent.isComposing) return false
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) setOpen({ ...open, at: (open.at + step + shown.length) % shown.length })
    else if (event.key === 'Enter' || event.key === 'Tab') pick(shown[open.at]?.name ?? shown[0].name)
    else if (event.key === 'Escape') setOpen(null)
    else return false
    event.preventDefault()
    return true
  }
  const picker = shown.length > 0 && open && <div role="listbox" aria-label="Agents" className="absolute bottom-full left-0 z-20 mb-1.5 flex w-[420px] max-w-full flex-col rounded-lg border border-hair bg-card p-1 text-sm shadow-menu">
    <div className="px-2 pt-1.5 pb-1 text-[12px] text-mute">Agents</div>
    {shown.map((agent, index) => <Button key={agent.id} type="button" variant="bare" role="option" aria-selected={index === open.at}
      className={cn('flex h-auto min-h-9 w-full items-center justify-start gap-2.5 rounded-md px-2 py-1.5 text-left font-normal', index === open.at && 'bg-tint')}
      onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setOpen({ ...open, at: index })} onClick={() => pick(agent.name)}>
      <Face agent={agent} size={24} />
      <span className="flex min-w-0 flex-1 items-baseline gap-2"><span className="shrink-0 font-medium text-ink">{agent.name}</span>{agent.about && <span className="min-w-0 truncate text-[12.5px] text-mute">{agent.about}</span>}</span>
    </Button>)}
  </div>
  return { picker, watch, keys, close: () => setOpen(null) }
}
