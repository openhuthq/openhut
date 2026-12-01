import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowUp02Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Face } from '@/components/agent-face'
import { I } from '@/components/kit'
import { useCreateThread } from '@/features/threads/api/threads'
import { PickList, useMentionGroups, type Choice } from '@/features/threads/components/mention-picker'
import { useAgents } from '@/lib/queries/agents'
import { TOUCH, useMedia } from '@/lib/media'
import { toastError } from '@/lib/toast'

export function NewThread() {
  const agents = useAgents().data ?? []
  const create = useCreateThread()
  const touch = useMedia(TOUCH)
  const [to, setTo] = useState<string[]>([])
  const [query, setQuery] = useState<string | null>(null)
  const [at, setAt] = useState(0)
  const [text, setText] = useState('')
  const groups = useMentionGroups({ query, members: [], people: false, skip: to })
  const flat = groups.flatMap((group) => group.picks)
  const picked = to.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])
  const pick = (choice: Choice) => {
    setTo((was) => [...was, choice.id])
    setQuery('')
    setAt(0)
  }
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step && flat.length) setAt((at + step + flat.length) % flat.length)
    else if ((event.key === 'Enter' || event.key === 'Tab') && query && flat.length) pick(flat[at] ?? flat[0])
    else if (event.key === 'Backspace' && !event.currentTarget.value && to.length) setTo(to.slice(0, -1))
    else if (event.key === 'Escape') setQuery(null)
    else return
    event.preventDefault()
  }
  const ready = to.length > 0 && !!text.trim() && !create.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) create.mutate({ agentIds: to, text: text.trim() }, { onError: toastError })
  }
  return <section className="flex min-w-0 flex-1 flex-col bg-card">
    <title>New thread · OpenHut</title>
    <div className="m-auto flex flex-col items-center gap-1.5 px-6 text-center">
      <h1 className="m-0 text-[20px]/[28px] font-semibold text-ink">New thread</h1>
      <p className="m-0 text-[14px] text-mute">Pick who’s in it. Add more later with @.</p>
    </div>
    <div className="shrink-0 px-8 pb-5 phone:px-3 phone:pb-3">
      <form onSubmit={submit} className="relative mx-auto flex max-w-[840px] flex-col gap-2 rounded-[22px] border border-ink bg-sidebar px-3 pt-2.5 pb-2.5 shadow-[0_6px_24px_-12px_oklch(0%_0_0/.18)] dark:border-mid">
        <div className="relative flex min-h-9 flex-wrap items-center gap-1.5 border-b border-hair px-1.5 pb-2">
          <span className="text-[14px] text-mute">To:</span>
          {picked.map((agent) => <span key={agent.id} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-soft pr-1 pl-1.5 text-[13px] font-medium text-ink">
            <Face agent={agent} size={18} />{agent.name}
            <Button type="button" variant="bare" aria-label={`Remove ${agent.name}`} onClick={() => setTo(to.filter((id) => id !== agent.id))} className="grid size-5 place-items-center rounded-full text-mute hover:bg-mid hover:text-ink"><I icon={Cancel01Icon} size={12} /></Button>
          </span>)}
          <Input value={query ?? ''} autoFocus={!touch} aria-label="To" placeholder={to.length ? 'Add another' : 'Add an agent…'} onChange={(event) => { setQuery(event.target.value); setAt(0) }} onFocus={() => setQuery(query ?? '')} onBlur={() => setQuery(null)} onKeyDown={keys}
            className="h-7 min-w-[120px] flex-1 border-0 bg-transparent px-1 text-[14px] shadow-none focus:border-0" />
          {query !== null && flat.length > 0 && <PickList groups={groups} at={at} label="Agents" className="absolute bottom-full left-0 mb-2" onPick={pick} onHover={setAt} />}
        </div>
        <Textarea variant="composer" name="text" rows={2} aria-label="Message" placeholder="What should they work on?" value={text} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (!touch && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }}
          className="min-h-[48px] w-full px-1.5 py-0.5 text-[15px]/[1.55]" />
        <div className="flex items-center justify-end">
          <Button type="submit" variant="send" className="rounded-full" aria-label="Send" title="Send" disabled={!ready}><I icon={ArrowUp02Icon} className="text-primary-foreground" /></Button>
        </div>
      </form>
    </div>
  </section>
}
