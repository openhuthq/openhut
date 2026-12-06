import { Children, useContext, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { I } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { HoldAnswer, useAnswer } from '@/lib/queries/asks'
import { remindersFrom } from '@/lib/reminders'

const typed = new Map<string, string>()
const WORD = '-mx-2 inline-flex min-h-[38px] cursor-pointer items-center gap-1 rounded-lg border-0 bg-transparent px-2 text-[14px] font-normal text-mute hover:text-ink focus-visible:text-ink data-popup-open:text-ink phone:min-h-11 phone:text-[15px]'

export type Words = { placeholder: string; maxLength: number; onSend: (text: string) => void }

export function AskActions({ agent, ask, words, children }: { agent: Agent; ask: Ask; words?: Words; children?: ReactNode }) {
  const answer = useAnswer(agent.id)
  const inbox = useContext(HoldAnswer)
  const [talk, setTalk] = useState(typed.has(ask.id))
  const [moved, setMoved] = useState(false)
  const show = (next: boolean) => { setMoved(true); setTalk(next) }
  const { placeholder, maxLength, onSend } = words ?? { placeholder: 'What should change?', maxLength: 500, onSend: (note: string) => answer.mutate({ id: ask.id, verb: 'declines', body: { note }, said: note }) }
  const dismiss = () => answer.mutate({ id: ask.id, verb: 'declines', body: {} })
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('words') ?? '').trim()
    if (text) onSend(text)
  }
  return <div data-answers className="flex min-w-0 flex-col gap-2" onKeyDown={(event) => { if (talk && event.key === 'Escape') { event.stopPropagation(); show(false) } }}>
    {talk && <form className="flex min-w-0 flex-wrap items-center gap-1.5" onSubmit={send}>
      <Input name="words" aria-label={`Reply to ${agent.name}`} placeholder={placeholder} maxLength={maxLength} autoComplete="off" enterKeyHint="send" autoFocus={moved} defaultValue={typed.get(ask.id)} onChange={(event) => typed.set(ask.id, event.target.value)} className="h-[38px] min-w-0 flex-1 rounded-full border-0 bg-soft px-4 phone:h-11 phone:text-[16px]" />
      <Button type="submit" variant="primary">Send</Button>
      <Button type="button" data-tool variant="bare" className={`${WORD} mx-0`} onClick={() => show(false)}>Cancel</Button>
    </form>}
    {!talk && <>
      {Children.toArray(children).length > 0 && <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>}
      <div className="flex items-center justify-between gap-3">
        <Button type="button" data-tool variant="bare" className={WORD} autoFocus={moved} onClick={() => show(true)}>Reply instead</Button>
        {inbox ? <DropdownMenu>
          <DropdownMenuTrigger data-tool className={WORD}>Later<I icon={ArrowDown01Icon} size={14} /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            {remindersFrom(new Date()).map(({ label, said, at }) => <DropdownMenuItem key={label} onClick={() => answer.mutate({ id: ask.id, verb: 'reminders', body: { at: at.toISOString() }, said })}>{label}</DropdownMenuItem>)}
            <DropdownMenuItem className="text-mute" onClick={dismiss}>Dismiss</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu> : <Button type="button" data-tool variant="bare" className={WORD} onClick={dismiss}>Dismiss</Button>}
      </div>
    </>}
  </div>
}
