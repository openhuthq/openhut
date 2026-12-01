import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { I } from '@/components/kit'
import { useCreateThread } from '@/features/threads/api/threads'
import { useMentions } from '@/features/threads/components/mention-picker'
import { taggedAgents } from '@/features/threads/members'
import { useAgents } from '@/lib/queries/agents'
import { TOUCH, useMedia } from '@/lib/media'
import { toastError } from '@/lib/toast'

export function NewThread() {
  const agents = useAgents().data ?? []
  const create = useCreateThread()
  const touch = useMedia(TOUCH)
  const [text, setText] = useState('')
  const mentions = useMentions({ members: [], onPicked: (box) => setText(box.value) })
  const agentIds = taggedAgents({ text, agents })
  const ready = agentIds.length > 0 && !create.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const people = mentions.tagged(text)
    if (ready) create.mutate({ agentIds, text: text.trim(), ...(people.length ? { people } : {}) }, { onError: toastError })
  }
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentions.keys(event)) return
    if (touch || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }
  return <section className="flex min-w-0 flex-1 flex-col bg-card">
    <title>New thread · OpenHut</title>
    <div className="m-auto flex flex-col items-center gap-1.5 px-6 text-center">
      <h1 className="m-0 text-[20px]/[28px] font-semibold text-ink">New thread</h1>
      <p className="m-0 text-[14px] text-mute">The first agent you tag leads it.</p>
    </div>
    <div className="shrink-0 px-8 pb-5 phone:px-3 phone:pb-3">
      <form onSubmit={submit} className="relative mx-auto flex max-w-[840px] flex-col gap-2 rounded-[22px] border border-ink bg-sidebar px-3 pt-3 pb-2.5 shadow-[0_6px_24px_-12px_oklch(0%_0_0/.18)] dark:border-mid">
        {mentions.picker}
        <Textarea variant="composer" name="text" rows={2} aria-label="Message" placeholder="Tag an agent with @ to start" autoFocus={!touch}
          onInput={(event) => { setText(event.currentTarget.value); mentions.watch(event.currentTarget) }} onClick={(event) => mentions.watch(event.currentTarget)} onBlur={mentions.close} onKeyDown={keys}
          className="min-h-[48px] w-full px-1.5 py-0.5 text-[15px]/[1.55]" />
        <div className="flex items-center justify-end">
          <Button type="submit" variant="send" className="rounded-full" aria-label="Send" title={agentIds.length ? 'Send' : 'Tag an agent with @ first'} disabled={!ready}><I icon={ArrowUp02Icon} className="text-primary-foreground" /></Button>
        </div>
      </form>
    </div>
  </section>
}
