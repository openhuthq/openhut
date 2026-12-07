import { Children, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { I } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { useAnswer } from '@/lib/queries/asks'

const typed = new Map<string, string>()
const FILL = 'rounded-lg bg-[color-mix(in_oklch,var(--ink)_5%,transparent)] transition-colors hover:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)] focus-within:bg-[color-mix(in_oklch,var(--ink)_9%,transparent)]'

export type Words = { placeholder: string; maxLength: number; onSend: (text: string) => void }

export function AskActions({ agent, ask, words, children }: { agent: Agent; ask: Ask; words?: Words | false; children?: ReactNode }) {
  const answer = useAnswer(agent.id)
  const [text, setText] = useState(typed.get(ask.id) ?? '')
  const [writing, setWriting] = useState(!!text)
  const { placeholder, maxLength, onSend } = (words || { placeholder: 'What should change?', maxLength: 500, onSend: (note: string) => answer.mutate({ id: ask.id, verb: 'declines', body: { note }, said: note }) })
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (text.trim()) onSend(text.trim())
  }
  return <div data-answers className="flex min-w-0 flex-col gap-1.5">
    {Children.toArray(children).length > 0 && <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>}
    {words !== false && (writing ? <form className={`flex h-10 min-w-0 items-center gap-2 pr-1 pl-3 ${FILL} phone:h-11`} onSubmit={send} onKeyDown={(event) => { if (event.key === 'Escape' && !text) { event.stopPropagation(); setWriting(false) } }}>
      <input name="words" aria-label={`Reply to ${agent.name}`} placeholder={placeholder} maxLength={maxLength} autoComplete="off" enterKeyHint="send" autoFocus value={text}
        onChange={(event) => { typed.set(ask.id, event.target.value); setText(event.target.value) }} onBlur={() => { if (!text) setWriting(false) }}
        className="min-w-0 flex-1 border-0 bg-transparent text-[14px] text-ink outline-none placeholder:text-mute phone:text-[16px]" />
      {text.trim() && <Button type="submit" data-tool variant="send" aria-label="Send" className="size-7 rounded-full p-0"><I icon={ArrowUp02Icon} size={15} className="text-primary-foreground" /></Button>}
    </form> : <Button type="button" data-tool variant="bare" onClick={() => setWriting(true)} className={`flex h-10 w-full items-center px-3 text-left text-[14px] font-medium text-mute ${FILL} hover:text-ink phone:h-11 phone:text-[16px]`}>Something else</Button>)}
  </div>
}
