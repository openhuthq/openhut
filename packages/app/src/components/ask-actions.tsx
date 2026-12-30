import { useContext, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { SendChat } from '@openhut/common/threads/thread.ts'
import { I } from '@/components/ui/icon'
import { PhoneHeader } from '@/components/push-list'
import { Dialog } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { Button, ButtonRow } from '@/components/ui/button'
import { HoldAnswer, snooze } from '@/db/asks'
import { notice } from '@/lib/toast'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const TYPED = 'openhut.ask.'

export function typedFor(key: string): string | undefined {
  try { return sessionStorage.getItem(TYPED + key) ?? undefined } catch { return undefined }
}

export function keepTyped({ key, text }: { key: string; text: string }) {
  try { sessionStorage.setItem(TYPED + key, text) } catch { return }
}

export function editedDraft(asks: Ask[]): SendChat['edited'] {
  return asks.flatMap(({ id, status, input }) => {
    const draft = status === 'open' ? typedFor(`${id}.draft`) : undefined
    return draft === undefined || draft === input.draft ? [] : [{ ask: id, draft }]
  })[0]
}

let left: string | undefined
const FILL = 'rounded-lg bg-[color-mix(in_oklch,var(--ink)_5%,transparent)] transition-colors hover:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)]'

export type Words = { placeholder: string; maxLength: number; refused?: boolean; onSend: (text: string) => void }

export function AskActions({ bot, ask, words, no = 'Decline', onDecline, children }: { bot: Bot; ask: Ask; words?: Words | false; no?: string; onDecline: (note?: string) => void; children?: ReactNode }) {
  const inbox = useContext(HoldAnswer)
  const [text, setText] = useState(typedFor(ask.id) ?? '')
  const phone = useMedia(PHONE)
  const [writing, show] = useState(!phone && left === ask.id)
  const trigger = useRef<HTMLButtonElement>(null)
  const setWriting = (open: boolean) => {
    left = open ? ask.id : undefined
    show(open)
  }
  const close = () => {
    setWriting(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  const { placeholder, maxLength, onSend } = (words || { placeholder: `What should ${bot.name} do instead?`, maxLength: 500, onSend: onDecline })
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!text.trim()) return
    onSend(text.trim())
    setWriting(false)
  }
  const field = <form className={`flex h-10 min-w-0 items-center gap-2 pr-1 pl-3 ${FILL} phone:h-11`} onSubmit={send}>
    <input name="words" aria-label={`Reply to ${bot.name}`} placeholder={placeholder} maxLength={maxLength} autoComplete="off" enterKeyHint="send" autoFocus value={text}
      onChange={(event) => { keepTyped({ key: ask.id, text: event.target.value }); setText(event.target.value) }}
      className="min-w-0 flex-1 border-0 bg-transparent text-sm text-ink outline-none placeholder:text-mute phone:text-[16px]" />
    {text.trim() && <Button type="submit" size="icon-sm" aria-label="Send" round><I icon={ArrowUp02Icon} size={15} className="text-primary-foreground" /></Button>}
  </form>
  const reply = words === false ? null : phone ? <>
    <Button size="sm" variant="quiet" data-write ref={trigger} aria-haspopup="dialog" aria-expanded={writing} onClick={() => setWriting(true)}>Write an answer</Button>
    {writing && <Dialog size="full" label={`Reply to ${bot.name}`} onClose={close} className="flex-col">
      <PhoneHeader title={`Reply to ${bot.name}`} label="Reply" onClose={close} />
      <div className="min-h-0 overflow-auto px-4 pb-4">{field}</div>
    </Dialog>}
  </> : <Popover open={writing} onOpenChange={setWriting}>
    <PopoverTrigger render={<Button size="sm" variant="quiet" data-write />}>Write an answer</PopoverTrigger>
    <PopoverContent align="start" className="w-[min(360px,calc(100vw-24px))] p-2">{field}</PopoverContent>
  </Popover>
  const decline = ask.kind !== 'call_tool' && (inbox || ask.kind !== 'send_card') && <Button size="sm" variant={words ? 'quiet' : 'secondary'} onClick={() => onDecline()}>{no}</Button>
  return <ButtonRow data-answers>{children}
    {!words && decline}
    {reply}
    {inbox && <Button size="sm" variant="quiet" onClick={() => snooze(ask.id, new Date(Date.now() + 3600_000).toISOString())
      .catch((error: Error) => notice({ title: 'Couldn’t snooze request', note: error.message, failure: true }))}>Snooze 1 hour</Button>}
    {words && !words.refused && decline}
  </ButtonRow>
}
