import { useState } from 'react'
import { CheckmarkCircle02Icon, Clock01Icon, Message01Icon, Notification03Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { isBrand } from '@/components/brand-icons'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/kit'
import { Option, RequestCard, type Decided } from '@/components/request-card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cardOf, hinted, replyOf, shortReply, type Card } from '@/features/inbox/model'
import type { AskExtra, AskIcon } from '@/lib/asks'
import { useAnswer } from '@/lib/queries/asks'

const ICONS: Record<string, IconSvgElement | undefined> = { clock: Clock01Icon, bell: Notification03Icon, chat: Message01Icon, spark: SparklesIcon, check: CheckmarkCircle02Icon }
const DECIDED: Partial<Record<Ask['status'], Decided>> = { done: { label: 'Answered', tone: 'success' }, declined: { label: 'Dismissed', tone: 'secondary' } }
const drafts = new Map<string, string>()

function Mark({ name, size }: { name: string; size: number }) {
  return isBrand(name) ? <Glyph name={name} size={size} /> : <I icon={ICONS[name] ?? Message01Icon} size={size} />
}

const CardIcon: AskIcon = ({ ask }) => <Mark name={cardOf(ask)?.icon ?? ''} size={20} />

const SendCard: AskExtra = ({ agent, ask }) => {
  const answer = useAnswer(agent.id)
  const card = cardOf(ask)
  const [draft, setDraft] = useState(drafts.get(ask.id) ?? card?.draft ?? '')
  if (!card) return null
  const edit = (text: string) => { drafts.set(ask.id, text); setDraft(text) }
  const reply = ({ text, said }: { text: string; said: string }) => answer.mutate({ id: ask.id, verb: 'approvals', body: { answer: { reply: text } }, said })
  const words = { placeholder: card.draft ? 'e.g. Make it shorter' : 'Your reply', maxLength: 10_000, onSend: (text: string) => reply({ text, said: text }) }
  const pick = (action: Card['actions'][number]) => reply({ text: replyOf({ reply: action.reply, draft, edited: draft !== (card.draft ?? '') }), said: shortReply(action) })
  const rows = hinted(card) || card.draft === undefined
  return <RequestCard agent={agent} change={ask} words={words} title={ask.title} description={card.text ?? null} error={answer.error?.message}
    decided={DECIDED[ask.status]}
    actions={!rows && card.actions.map((action, index) => <Button key={index} type="button" variant={index ? 'secondary' : 'primary'} disabled={answer.isPending} onClick={() => pick(action)}>
      {action.icon && <Mark name={action.icon} size={17} />}{action.label}
    </Button>)}>
    {card.draft !== undefined && ask.status === 'open' && <Textarea variant="plain" aria-label="Draft" value={draft} maxLength={8000} onChange={(event) => edit(event.target.value)} />}
    {rows && ask.status === 'open' && <div className="flex flex-col gap-0.5">
      {card.actions.map((action, index) => <Option key={index} number={index + 1} label={action.label} hint={action.hint?.trim()} recommended={action.recommended} disabled={answer.isPending} onClick={() => pick(action)} />)}
    </div>}
  </RequestCard>
}

export const cards = { send_card: SendCard }
