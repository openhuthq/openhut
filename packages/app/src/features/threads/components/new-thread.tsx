import { useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react'
import type { OpenHutAgent } from '@/lib/openhut'
import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { I } from '@/components/kit'
import { Face } from '@/components/agent-face'
import { cn } from '@/lib/utils'
import { useCreateThread } from '@/features/threads/api/threads'
import { useMentions } from '@/features/threads/components/mention-picker'
import { taggedAgents } from '@/features/threads/members'
import { useAgents } from '@/lib/queries/agents'
import { TOUCH, useMedia } from '@/lib/media'
import { toastError } from '@/lib/toast'

export function NewThread({ lead }: { lead?: OpenHutAgent }) {
  const agents = useAgents().data ?? []
  const create = useCreateThread()
  const touch = useMedia(TOUCH)
  const [text, setText] = useState('')
  const [chip, setChip] = useState(!!lead)
  const [indent, setIndent] = useState(0)
  const chipRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => setIndent(chip && chipRef.current ? chipRef.current.offsetWidth + 6 : 0), [chip, lead?.name])
  const mentions = useMentions({ members: [], onPicked: (box) => setText(box.value) })
  const said = chip && lead ? `@${lead.name} ${text}` : text
  const agentIds = taggedAgents({ text: said, agents })
  const ready = agentIds.length > 0 && !!text.trim() && !create.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const people = mentions.tagged(text)
    if (ready) create.mutate({ agentIds, text: said.trim(), ...(people.length ? { people } : {}) }, { onError: toastError })
  }
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const box = event.currentTarget
    if (event.key === 'Backspace' && chip && box.selectionStart === 0 && box.selectionEnd === 0) {
      event.preventDefault()
      setChip(false)
      return
    }
    if (mentions.keys(event)) return
    if (touch || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    box.form?.requestSubmit()
  }
  return <section className="flex min-w-0 flex-1 flex-col bg-card">
    <title>New thread · OpenHut</title>
    <div className="m-auto flex w-full max-w-[680px] flex-col items-center gap-6 px-8 pb-20 phone:px-3">
      <span aria-hidden className="-mb-1 flex">{agents.slice(0, 5).map((agent, index) => <span key={agent.id} className={cn('flex rounded-full bg-card', index > 0 && '-ml-3')}><Face agent={agent} size={44} /></span>)}</span>
      <h1 className="m-0 text-[26px]/[32px] font-medium tracking-[-0.01em] text-ink">What should we work on?</h1>
      <form onSubmit={submit} className="relative flex w-full flex-col gap-2 rounded-xl border border-ink bg-sidebar px-3 pt-3 pb-2.5 shadow-[0_6px_24px_-12px_oklch(0%_0_0/.18)] dark:border-mid">
        {mentions.picker}
        <div className="relative">
          {chip && lead && <span ref={chipRef} className="pointer-events-none absolute top-0.5 left-1.5 inline-flex h-6 items-center gap-1.5 rounded-md bg-tint pr-2 pl-1 text-[14px] font-medium text-ink"><Face agent={lead} size={22} className="-my-1" />@{lead.name}</span>}
          <Textarea variant="composer" name="text" rows={2} aria-label={chip && lead ? `Message to ${lead.name}` : 'Message'} placeholder={chip ? 'Ask anything, or tag another agent with @' : 'Tag an agent with @ to start'} autoFocus={!touch}
            style={{ '--i': `${indent}px` } as CSSProperties}
            onInput={(event) => { setText(event.currentTarget.value); mentions.watch(event.currentTarget) }} onClick={(event) => mentions.watch(event.currentTarget)} onBlur={mentions.close} onKeyDown={keys}
            className="min-h-[48px] w-full px-1.5 py-0.5 indent-(--i) text-[15px]/[1.55]" />
        </div>
        <div className="flex items-center justify-end">
          <Button type="submit" variant="send" className="rounded-full" aria-label="Send" title={agentIds.length ? 'Send' : 'Tag an agent with @ first'} disabled={!ready}><I icon={ArrowUp02Icon} className="text-primary-foreground" /></Button>
        </div>
      </form>
      <p className="m-0 text-[12.5px]/[18px] font-book text-mute">Sending starts a new thread. Tag more agents with @.</p>
    </div>
  </section>
}
