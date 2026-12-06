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
import { mentionParts, plainText, taggedAgents } from '@/features/threads/members'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { draftOf, keepDraft } from '@/features/threads/components/composer'
import { useAgents } from '@/lib/queries/agents'
import { useOwner, usePeople } from '@/lib/queries/people'
import { TOUCH, useMedia } from '@/lib/media'
import { toastError } from '@/lib/toast'

const NEW_DRAFT = 'new-thread'
const SPACE_DRAFT = 'new-space'

export function NewThread({ lead }: { lead?: OpenHutAgent }) {
  const agents = useAgents().data ?? []
  const back = usePhoneBack()
  const create = useCreateThread()
  const touch = useMedia(TOUCH)
  const space = !lead
  const draft = space ? SPACE_DRAFT : NEW_DRAFT
  const [first] = useState(() => draftOf(draft))
  const [text, setText] = useState(first)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { box.current?.setSelectionRange(first.length, first.length) }, [first])
  const mentions = useMentions({ members: [], below: true, onPicked: (element) => setText(element.value) })
  const tagged = taggedAgents({ text, agents })
  const agentIds = lead ? [...new Set([lead.id, ...tagged])] : tagged
  const me = useOwner()
  const people = (usePeople().data ?? []).filter((person) => person.email !== me)
  const words = mentionParts({ text, agents, typed: true, mentions: people.map((person) => ({ id: person.email, kind: 'person', name: person.name })) }).filter((part) => typeof part === 'string').join('').trim()
  const ready = agentIds.length >= (space ? 2 : 1) && !!words && !create.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const typed = box.current?.value ?? text
    const people = mentions.tagged(typed)
    if (!ready) return
    focusNextComposer()
    keepDraft({ threadId: draft, text: '' })
    create.mutate({ agentIds, text: plainText(typed), ...(people.length ? { people } : {}), ...(space ? { space } : {}) }, { onError: (error) => { keepDraft({ threadId: draft, text: typed }); toastError(error) } })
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
    <title>{space ? 'New Space' : 'New thread'} · OpenHut</title>
    <div className="m-auto flex w-full max-w-[768px] flex-col items-center gap-5 px-8 pb-20 phone:mt-6 phone:mb-0 phone:px-4 phone:pb-0">
      {lead ? <Face agent={lead} size={48} snug /> : <span aria-hidden className="flex">{agents.slice(0, 4).map((agent, index) => <span key={agent.id} className={cn('flex rounded-full bg-canvas', index > 0 && '-ml-3')}><Face agent={agent} size={40} snug /></span>)}</span>}
      <h1 className="m-0 text-[22px]/[28px] font-medium tracking-[-0.01em] text-ink">{lead ? `New thread with ${lead.name}` : 'New Space'}</h1>
      <form onSubmit={submit} className="relative flex w-full flex-col gap-2 rounded-[10px] border border-[color-mix(in_oklch,var(--ink)_12%,transparent)] bg-card px-3 pt-3 pb-2.5 shadow-[0_1px_2px_oklch(0%_0_0/.05)] transition-[border-color] focus-within:border-[color-mix(in_oklch,var(--ink)_24%,transparent)] dark:border-[color-mix(in_oklch,var(--ink)_15%,transparent)] dark:bg-[color-mix(in_oklch,var(--ink)_4.5%,transparent)] phone:[&>[role=listbox]]:w-full">
        {mentions.picker}
        <div className="relative flex">
          <MentionLayer box={box} className="px-1.5 py-0.5 text-[15px]/[1.55]" />
          <Textarea ref={box} variant="composer" name="text" rows={2} aria-label="Message" placeholder={lead ? `Message ${lead.name}` : 'Tag two or more agents with @ and say what it is for'} autoFocus defaultValue={first}
            onInput={(event) => { setText(event.currentTarget.value); keepDraft({ threadId: draft, text: event.currentTarget.value }); mentions.watch(event.currentTarget) }} onClick={(event) => mentions.watch(event.currentTarget)} onBlur={mentions.close} onKeyDown={keys}
            className="relative min-h-[48px] w-full px-1.5 py-0.5 text-[15px]/[1.55] text-transparent caret-ink selection:bg-ink/20 selection:text-transparent field-sizing-content [scrollbar-gutter:stable]" />
        </div>
        <div className="flex items-center justify-end">
          <Button type="submit" variant="send" className="rounded-full" aria-label="Send" title={ready || !space ? 'Send' : 'Tag two or more agents with @ first'} disabled={!ready}><I icon={ArrowUp02Icon} className="text-primary-foreground" /></Button>
        </div>
      </form>
      <p className="m-0 text-[12.5px]/[18px] font-book text-mute">{lead ? 'Tag more agents with @ to bring them in.' : 'Everyone you tag joins one shared chat. It gets its name from your first message.'}</p>
    </div>
  </section>
}
