import { useContext, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp02Icon, Clock01Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { I } from '@/components/ui/icon'
import { PhoneHeader } from '@/components/push-list'
import { Dialog } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { Button } from '@/components/ui/button'
import { HoldAnswer, snooze, useAnswer } from '@/db/asks'
import { notice } from '@/lib/toast'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const typed = new Map<string, string>()
const FILL = 'rounded-lg bg-[color-mix(in_oklch,var(--ink)_5%,transparent)] transition-colors hover:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)]'

export type Words = { placeholder: string; maxLength: number; onSend: (text: string) => void }

export function AskActions({ bot, ask, words, children }: { bot: Bot; ask: Ask; words?: Words | false; children?: ReactNode }) {
  const answer = useAnswer(bot.id)
  const inbox = useContext(HoldAnswer)
  const [text, setText] = useState(typed.get(ask.id) ?? '')
  const phone = useMedia(PHONE)
  const [writing, setWriting] = useState(!phone && !!text)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => {
    setWriting(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  const { placeholder, maxLength, onSend } = (words || { placeholder: `What should ${bot.name} do instead?`, maxLength: 500, onSend: (note: string) => answer.mutate({ id: ask.id, verb: 'declines', body: { note }, said: note }) })
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!text.trim()) return
    onSend(text.trim())
    typed.delete(ask.id)
    setText('')
    setWriting(false)
  }
  const field = <form className={`flex h-10 min-w-0 items-center gap-2 pr-1 pl-3 ${FILL} phone:h-11`} onSubmit={send}>
    <input name="words" aria-label={`Reply to ${bot.name}`} placeholder={placeholder} maxLength={maxLength} autoComplete="off" enterKeyHint="send" autoFocus value={text}
      onChange={(event) => { typed.set(ask.id, event.target.value); setText(event.target.value) }}
      className="min-w-0 flex-1 border-0 bg-transparent text-sm text-ink outline-none placeholder:text-mute phone:text-[16px]" />
    {text.trim() && <Button type="submit" data-tool size="icon-sm" aria-label="Send" round><I icon={ArrowUp02Icon} size={15} className="text-primary-foreground" /></Button>}
  </form>
  const reply = words === false ? null : phone ? <>
    <Button size="xs" variant="quiet" ref={trigger} data-tool aria-haspopup="dialog" aria-expanded={writing} onClick={() => setWriting(true)}>Reply</Button>
    {writing && <Dialog size="full" label={`Reply to ${bot.name}`} onClose={close} className="flex-col">
      <PhoneHeader title={`Reply to ${bot.name}`} label="Reply" onClose={close} />
      <div className="min-h-0 overflow-auto px-4 pb-4">{field}</div>
    </Dialog>}
  </> : <Popover open={writing} onOpenChange={setWriting}>
    <PopoverTrigger render={<Button size="xs" variant="quiet" data-tool />}>Reply</PopoverTrigger>
    <PopoverContent align="start" className="w-[min(360px,calc(100vw-24px))] p-2">{field}</PopoverContent>
  </Popover>
  const dismiss = ask.status === 'open' && ask.kind !== 'call_tool' && <Button size="xs" variant="quiet" data-tool onClick={() => answer.mutate({ id: ask.id, verb: 'declines', body: {}, said: 'Dismissed' })}>Dismiss</Button>
  return <div data-answers className="flex min-w-0 flex-wrap [&>[data-tool]:first-child]:-ml-1.5 items-center gap-x-1.5 gap-y-1 [&_[data-slot=button]:not([data-tool])]:h-auto [&_[data-slot=button]:not([data-tool])]:min-h-[30px] [&_[data-slot=button]:not([data-tool])]:max-w-full [&_[data-slot=button]:not([data-tool])]:rounded-[15px] [&_[data-slot=button]:not([data-tool])]:px-3.5 [&_[data-slot=button]:not([data-tool])]:py-1 [&_[data-slot=button]:not([data-tool])]:whitespace-normal phone:[&_[data-slot=button]:not([data-tool])]:min-h-11 phone:[&_[data-slot=button]:not([data-tool])]:rounded-xl phone:[&_button]:min-h-11! phone:[&_button]:min-w-11 pointer-coarse:[&_button]:min-h-11! pointer-coarse:[&_button]:min-w-11">{children}{reply}
    {inbox && ask.status === 'open' && <Button size="xs" variant="secondary" onClick={() => snooze(ask.id, new Date(Date.now() + 3600_000).toISOString())
      .catch((error: Error) => notice({ title: 'Couldn’t snooze request', note: error.message, failure: true }))}><I icon={Clock01Icon} size={15} />Snooze 1 hour</Button>}
    {dismiss}
  </div>
}
