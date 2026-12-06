import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { OpenHutAgent } from '@/lib/openhut'
import { ArrowLeft01Icon, ArrowUp02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { I, ICON_BUTTON } from '@/components/kit'
import { focusNextComposer, usePhoneBack } from '@/lib/layout'
import { Face } from '@/components/agent-face'
import { cn } from '@/lib/utils'
import { useCreateThread } from '@/features/threads/api/threads'
import { useMentions } from '@/features/threads/components/mention-picker'
import { mentionParts, taggedAgents } from '@/features/threads/members'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { draftOf, keepDraft } from '@/features/threads/components/composer'
import { useAgents } from '@/lib/queries/agents'
import { useOwner, usePeople } from '@/lib/queries/people'
import { TOUCH, useMedia } from '@/lib/media'
import { toastError } from '@/lib/toast'

const NEW_DRAFT = 'new-thread'

export function NewThread({ lead }: { lead?: OpenHutAgent }) {
  const agents = useAgents().data ?? []
  const back = usePhoneBack()
  const create = useCreateThread()
  const touch = useMedia(TOUCH)
  const tag = lead ? `@${lead.name} ` : ''
  const [first] = useState(() => draftOf(NEW_DRAFT) || tag)
  const [text, setText] = useState(first)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { box.current?.setSelectionRange(first.length, first.length) }, [first])
  const mentions = useMentions({ members: [], below: true, onPicked: (element) => setText(element.value) })
  const agentIds = taggedAgents({ text, agents })
  const me = useOwner()
  const people = (usePeople().data ?? []).filter((person) => person.email !== me)
  const words = mentionParts({ text, agents, typed: true, mentions: people.map((person) => ({ id: person.email, kind: 'person', name: person.name })) }).filter((part) => typeof part === 'string').join('').trim()
  const ready = agentIds.length > 0 && !!words && !create.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const typed = box.current?.value ?? text
    const people = mentions.tagged(typed)
    if (!ready) return
    focusNextComposer()
    keepDraft({ threadId: NEW_DRAFT, text: '' })
    create.mutate({ agentIds, text: typed.trim(), ...(people.length ? { people } : {}) }, { onError: (error) => { keepDraft({ threadId: NEW_DRAFT, text: typed }); toastError(error) } })
  }
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentions.keys(event)) return
    if (touch || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }
  return <section className="flex min-w-0 flex-1 flex-col bg-canvas">
    <div className="hidden h-16 shrink-0 items-center px-4 phone:flex">
      <Button type="button" variant="bare" aria-label="Back" className={cn(ICON_BUTTON, 'float size-11 rounded-full bg-card text-ink')} onClick={back}><I icon={ArrowLeft01Icon} size={20} /></Button>
    </div>
    <title>New thread · OpenHut</title>
    <div className="m-auto flex w-full max-w-[680px] flex-col items-center gap-6 px-8 pb-20 phone:mt-6 phone:mb-0 phone:px-4 phone:pb-0">
      <span aria-hidden className="-mb-1 flex">{agents.slice(0, 5).map((agent, index) => <span key={agent.id} className={cn('flex rounded-full bg-card', index > 0 && '-ml-3')}><Face agent={agent} size={44} /></span>)}</span>
      <h1 className="m-0 text-[26px]/[32px] font-medium tracking-[-0.01em] text-ink">What should we work on?</h1>
      <form onSubmit={submit} className="relative flex w-full flex-col gap-2 rounded-xl border border-hair bg-sidebar px-3 pt-3 pb-2.5 shadow-[0_6px_24px_-12px_oklch(0%_0_0/.18)] focus-within:border-ink dark:focus-within:border-[color-mix(in_oklch,var(--ink)_60%,transparent)] phone:focus-within:border-[color-mix(in_oklch,var(--ink)_22%,transparent)] phone:focus-within:shadow-[0_6px_24px_-12px_oklch(0%_0_0/.18)] phone:[&>[role=listbox]]:w-full">
        {mentions.picker}
        <div className="relative flex">
          <MentionLayer box={box} className="px-1.5 py-0.5 text-[15px]/[1.55]" />
          <Textarea ref={box} variant="composer" name="text" rows={2} aria-label="Message" placeholder="Tag an agent with @ to start" autoFocus defaultValue={first}
            onInput={(event) => { setText(event.currentTarget.value); keepDraft({ threadId: NEW_DRAFT, text: event.currentTarget.value === tag ? '' : event.currentTarget.value }); mentions.watch(event.currentTarget) }} onClick={(event) => mentions.watch(event.currentTarget)} onBlur={mentions.close} onKeyDown={keys}
            className="relative min-h-[48px] w-full px-1.5 py-0.5 text-[15px]/[1.55] text-transparent caret-ink selection:bg-ink/20 selection:text-transparent field-sizing-content [scrollbar-gutter:stable]" />
        </div>
        <div className="flex items-center justify-end">
          <Button type="submit" variant="send" className="rounded-full" aria-label="Send" title={agentIds.length ? 'Send' : 'Tag an agent with @ first'} disabled={!ready}><I icon={ArrowUp02Icon} className="text-primary-foreground" /></Button>
        </div>
      </form>
      <p className="m-0 text-[12.5px]/[18px] font-book text-mute">Sending starts a new thread. Tag more agents with @.</p>
    </div>
  </section>
}
