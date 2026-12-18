import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { CARD_LINK, I } from '@/components/kit'
import { PhoneHeader } from '@/components/push-list'
import { Dialog } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { Button } from '@/components/ui/button'
import { useAnswer } from '@/lib/queries/asks'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const typed = new Map<string, string>()
const FILL = 'rounded-lg bg-[color-mix(in_oklch,var(--ink)_5%,transparent)] transition-colors hover:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)] focus-within:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)]'

export type Words = { placeholder: string; maxLength: number; onSend: (text: string) => void }

export function AskActions({ agent, ask, words, children }: { agent: Agent; ask: Ask; words?: Words | false; children?: ReactNode }) {
  const answer = useAnswer(agent.id)
  const [text, setText] = useState(typed.get(ask.id) ?? '')
  const phone = useMedia(PHONE)
  const [writing, setWriting] = useState(!phone && !!text)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => {
    setWriting(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  const { placeholder, maxLength, onSend } = (words || { placeholder: `What should ${agent.name} do instead?`, maxLength: 500, onSend: (note: string) => answer.mutate({ id: ask.id, verb: 'declines', body: { note }, said: note }) })
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!text.trim()) return
    onSend(text.trim())
    typed.delete(ask.id)
    setText('')
    setWriting(false)
  }
  const field = <form className={`flex h-10 min-w-0 items-center gap-2 pr-1 pl-3 ${FILL} phone:h-11`} onSubmit={send}>
    <input name="words" aria-label={`Reply to ${agent.name}`} placeholder={placeholder} maxLength={maxLength} autoComplete="off" enterKeyHint="send" autoFocus value={text}
      onChange={(event) => { typed.set(ask.id, event.target.value); setText(event.target.value) }}
      className="min-w-0 flex-1 border-0 bg-transparent text-sm text-ink outline-none placeholder:text-mute phone:text-[16px]" />
    {text.trim() && <Button type="submit" data-tool size="icon-sm" aria-label="Send" className="rounded-full"><I icon={ArrowUp02Icon} size={15} className="text-primary-foreground" /></Button>}
  </form>
  const reply = words === false ? null : phone ? <>
    <Button ref={trigger} type="button" data-tool variant="bare" className={CARD_LINK} aria-haspopup="dialog" aria-expanded={writing} onClick={() => setWriting(true)}>Reply</Button>
    {writing && <Dialog size="full" label={`Reply to ${agent.name}`} onClose={close} className="flex-col">
      <PhoneHeader title={`Reply to ${agent.name}`} label="Reply" onClose={close} />
      <div className="min-h-0 overflow-auto px-4 pb-4">{field}</div>
    </Dialog>}
  </> : <Popover open={writing} onOpenChange={setWriting}>
    <PopoverTrigger render={<Button type="button" data-tool variant="bare" className={CARD_LINK} />}>Reply</PopoverTrigger>
    <PopoverContent align="start" className="w-[min(360px,calc(100vw-24px))] p-2">{field}</PopoverContent>
  </Popover>
  const dismiss = ask.status === 'open' && ask.kind !== 'call_tool' && <Button type="button" data-tool variant="bare" className={CARD_LINK} onClick={() => answer.mutate({ id: ask.id, verb: 'declines', body: {}, said: 'Dismissed' })}>Dismiss</Button>
  return <div data-answers className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 phone:[&_button]:min-h-11! phone:[&_button]:min-w-11 pointer-coarse:[&_button]:min-h-11! pointer-coarse:[&_button]:min-w-11">{children}{reply}{dismiss}</div>
}
