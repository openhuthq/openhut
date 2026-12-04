import { useContext, useState, type FormEvent, type ReactNode } from 'react'
import { Cancel01Icon, Message01Icon, Notification03Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { I } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { HoldAnswer, useAnswer } from '@/lib/queries/asks'
import { remindersFrom } from '@/lib/reminders'

type Mode = 'talk' | 'later'
const typed = new Map<string, string>()

export type Words = { placeholder: string; maxLength: number; onSend: (text: string) => void }

export function AskActions({ agent, ask, words, children }: { agent: Agent; ask: Ask; words?: Words; children?: ReactNode }) {
  const answer = useAnswer(agent.id)
  const inbox = useContext(HoldAnswer)
  const [mode, setMode] = useState<Mode | undefined>(typed.has(ask.id) ? 'talk' : undefined)
  const [left, setLeft] = useState<Mode | 'buttons'>()
  const show = (next?: Mode) => { setLeft(mode ?? 'buttons'); setMode(next) }
  const { placeholder, maxLength, onSend } = words ?? { placeholder: 'What should change?', maxLength: 500, onSend: (note: string) => answer.mutate({ id: ask.id, verb: 'declines', body: { note }, said: note }) }
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('words') ?? '').trim()
    if (text) onSend(text)
  }
  return <div data-answers className="flex min-h-[38px] min-w-0 flex-wrap items-center gap-1.5 phone:min-h-11" onKeyDown={(event) => { if (mode && event.key === 'Escape') { event.stopPropagation(); show() } }}>
    {mode === 'talk' && <form className="flex min-w-0 flex-1 gap-1.5" onSubmit={send}>
      <Input name="words" aria-label={`Reply to ${agent.name}`} placeholder={placeholder} maxLength={maxLength} autoComplete="off" enterKeyHint="send" autoFocus={left !== undefined} defaultValue={typed.get(ask.id)} onChange={(event) => typed.set(ask.id, event.target.value)} className="h-[38px] min-w-0 flex-1 rounded-full border-0 bg-soft px-4 phone:h-11 phone:text-[16px]" />
      <Button type="submit" variant="primary">Send</Button>
    </form>}
    {mode === 'later' && remindersFrom(new Date()).map(({ label, said, at }, index) => <Button key={label} type="button" variant="secondary" className="px-3.5!" autoFocus={index === 0}
      onClick={() => { show(); answer.mutate({ id: ask.id, verb: 'reminders', body: { at: at.toISOString() }, said }) }}>{label}</Button>)}
    {mode && <Tool icon={Cancel01Icon} label="Back" onClick={() => show()} />}
    {!mode && <>
      {children}
      <span className="flex gap-0.5">
        <Tool icon={Message01Icon} label="Reply in your own words" focus={left === 'talk'} onClick={() => show('talk')} />
        {inbox && <Tool icon={Notification03Icon} label="Remind me later" focus={left === 'later'} onClick={() => show('later')} />}
        <Tool icon={Cancel01Icon} label="Dismiss" onClick={() => answer.mutate({ id: ask.id, verb: 'declines', body: {} })} />
      </span>
    </>}
  </div>
}

function Tool({ icon, label, focus, onClick }: { icon: IconSvgElement; label: string; focus?: boolean; onClick: () => void }) {
  return <Button type="button" data-tool variant="ghost" size="icon" aria-label={label} title={label} autoFocus={focus} onClick={onClick} className="size-[38px] rounded-full phone:size-11"><I icon={icon} size={18} /></Button>
}
