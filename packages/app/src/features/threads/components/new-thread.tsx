import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { Bot } from '@openhut/common/bots/bot.ts'
import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { PhoneHeader } from '@/components/push-list'
import { I } from '@/components/kit'
import { focusNextComposer, usePhoneBack } from '@/lib/layout'
import { Face } from '@/components/bot-face'
import { useCreateThread } from '@/features/threads/api/threads'
import { useMentions } from '@/features/threads/components/mention-picker'
import { mentionParts, plainText, taggedBots } from '@/features/threads/members'
import { MentionLayer } from '@/features/threads/components/mention-layer'
import { draftOf, keepDraft } from '@/features/threads/components/composer'
import { useBots } from '@/lib/queries/bots'
import { useAsks } from '@/lib/queries/asks'
import { useOwner, usePeople } from '@/lib/queries/people'
import { PHONE, TOUCH, useMedia } from '@/lib/media'
import { Feedback } from '@/components/feedback'

const draft = 'new-thread'

export function NewThread({ lead }: { lead: Bot }) {
  const bots = useBots().data ?? []
  const back = usePhoneBack()
  const create = useCreateThread()
  useAsks(lead.id)
  const phone = useMedia(PHONE)
  const touch = useMedia(TOUCH)
  const [first] = useState(() => draftOf(draft))
  const [text, setText] = useState(first)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { box.current?.setSelectionRange(first.length, first.length) }, [first])
  const mentions = useMentions({ members: [], below: true, onPicked: (element) => setText(element.value) })
  const tagged = taggedBots({ text, bots })
  const botIds = [...new Set([lead.id, ...tagged])]
  const me = useOwner()
  const people = (usePeople().data ?? []).filter((person) => person.email !== me)
  const words = mentionParts({ text, bots, typed: true, mentions: people.map((person) => ({ id: person.email, kind: 'person', name: person.name })) }).filter((part) => typeof part === 'string').join('').trim()
  const ready = !!words && !create.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const typed = box.current?.value ?? text
    const people = mentions.tagged(typed)
    if (!ready) return
    focusNextComposer()
    keepDraft({ threadId: draft, text: '' })
    create.mutate({ agentIds: botIds, text: plainText(typed), ...(people.length ? { people } : {}) }, { onError: () => { keepDraft({ threadId: draft, text: typed }); box.current?.focus() } })
  }
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentions.keys(event)) return
    if (touch || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }
  return <section className="flex min-w-0 flex-1 flex-col bg-canvas">
    <div className="hidden phone:block"><PhoneHeader back title={<span className="truncate">New thread with {lead.name}</span>} label="New thread" onClose={back} /></div>
    <title>New thread · OpenHut</title>
    <div className="m-auto flex w-full max-w-[840px] flex-col items-center gap-5 px-8 pb-20 phone:mt-0 phone:mb-0 phone:min-h-0 phone:flex-1 phone:px-4 phone:pb-2 phone:in-data-keyboard:gap-2">
      <div className="phone:hidden"><Face bot={lead} size={48} snug /></div>
      <h1 className="m-0 max-w-full wrap-anywhere text-center text-[24px]/[32px] font-semibold tracking-[-0.01em] text-ink phone:hidden">New thread with {lead.name}</h1>
      <form onSubmit={submit} className="relative flex w-full flex-col gap-2 rounded-[10px] border border-mid bg-card px-3 pt-3 pb-2.5 transition-[border-color] dark:bg-[color-mix(in_oklch,var(--ink)_4.5%,transparent)] phone:shrink-0">
        {!phone && mentions.picker}
        <div className="relative flex">
          <MentionLayer box={box} className="px-1.5 py-0.5 text-base/[1.55] phone:text-[16px]/[1.55] pointer-coarse:text-[16px]/[1.55]" />
          <Textarea ref={box} variant="composer" name="text" rows={2} aria-label="Message" placeholder={`Message ${lead.name}`} autoFocus defaultValue={first}
            onInput={(event) => { setText(event.currentTarget.value); keepDraft({ threadId: draft, text: event.currentTarget.value }); mentions.watch(event.currentTarget) }} onClick={(event) => mentions.watch(event.currentTarget)} onBlur={mentions.close} onKeyDown={keys}
            className="relative min-h-[48px] w-full phone:in-data-keyboard:max-h-[max(48px,calc(100dvh-var(--kb)-290px))] px-1.5 py-0.5 text-base/[1.55] phone:text-[16px]/[1.55] pointer-coarse:text-[16px]/[1.55] text-transparent caret-ink selection:bg-ink/20 selection:text-transparent field-sizing-content [scrollbar-gutter:stable]" />
        </div>
        <div className="flex items-center justify-end">
          <Button type="submit" size="icon" className="rounded-full" aria-label="Send" title="Send" disabled={!ready}><I icon={ArrowUp02Icon} className="text-primary-foreground" /></Button>
        </div>
        <Feedback error={create.error} message="Couldn’t confirm the new thread. Check Threads before sending again." />
      </form>
      {phone && mentions.picker ? mentions.picker : <p className="m-0 text-[13px] font-book text-mute">Tag more bots with @ to bring them in.</p>}
    </div>
  </section>
}
