import { useState } from 'react'
import { CheckmarkCircle02Icon, Clock01Icon, Message01Icon, Notification03Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { answerLine } from '@openhut/common/asks/chosen.ts'
import { isBrand } from '@/config/brand-icons'
import { Glyph } from '@/components/glyph'
import { I } from '@/components/ui/icon'
import { keepTyped, typedFor } from '@/components/ask-actions'
import { Option, RequestCard } from '@/components/request-card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cardOf, hinted, lacksDraft, placesDraft, refuses, replyOf, shortReply, type Card } from '@/features/inbox/model'
import type { AskView } from '@/lib/asks'
import { useAnswer } from '@/db/asks'
import { useOwner, usePersonName } from '@/db/people'

const ICONS: Record<string, IconSvgElement | undefined> = { clock: Clock01Icon, bell: Notification03Icon, chat: Message01Icon, spark: SparklesIcon, check: CheckmarkCircle02Icon }
const LONG_LABEL = 24

function Mark({ name, size }: { name: string; size: number }) {
  return isBrand(name) ? <Glyph name={name} size={size} /> : <I icon={ICONS[name] ?? Message01Icon} size={size} />
}

const SendCard: AskView = ({ bot, ask }) => {
  const answer = useAnswer(bot.id)
  const me = useOwner()
  const nameOf = usePersonName()
  const card = cardOf(ask)
  const [draft, setDraft] = useState(typedFor(`${ask.id}.draft`) ?? card?.draft ?? '')
  if (!card) return <RequestCard bot={bot} change={ask} error={ask.status === 'open' ? 'This card can’t be shown. Write your answer instead.' : undefined} words={{ placeholder: 'Your answer', maxLength: 10_000, onSend: (text) => answer.mutate({ id: ask.id, verb: 'approvals', body: { answer: { reply: text } }, said: text }) }} />
  const edit = (text: string) => { keepTyped({ key: `${ask.id}.draft`, text }); setDraft(text) }
  const changed = draft !== (card.draft ?? '')
  const reply = ({ text, said }: { text: string; said: string }) => answer.mutate({ id: ask.id, verb: 'approvals', body: { answer: { reply: text } }, said })
  const words = { placeholder: card.draft ? 'e.g. Make it shorter' : 'Your answer', maxLength: 10_000, refused: refuses(card), onSend: (text: string) => reply({ text: replyOf({ reply: text, draft, edited: changed }), said: text }) }
  const pick = (action: Card['actions'][number]) => reply({ text: replyOf({ reply: action.reply, draft, edited: !placesDraft(card) && changed }), said: shortReply(action) })
  const stuck = ({ reply }: Card['actions'][number]) => answer.isPending || lacksDraft({ reply, draft })
  const line = answerLine({ ask, name: ask.answeredBy && ask.answeredBy !== me ? nameOf(ask.answeredBy) : undefined })
  const rows = hinted(card) || card.actions.some(({ label }) => label.length > LONG_LABEL)
  const buttons = [...card.actions].sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended))
  return <RequestCard bot={bot} change={ask} outcome={line} words={words} description={card.text ?? null} error={answer.error?.message}
    actions={!rows && buttons.map((action, index) => <Button size="sm" key={index} variant={index ? 'secondary' : 'default'} disabled={stuck(action)} onClick={() => pick(action)}>
      {action.icon && <Mark name={action.icon} size={17} />}{action.label}
    </Button>)}>
    {card.draft !== undefined && ask.status === 'open' && <Textarea aria-label="Draft" value={draft} maxLength={8000} onChange={(event) => edit(event.target.value)} />}
    {rows && ask.status === 'open' && <div className="flex flex-col gap-1.5">
      {card.actions.map((action, index) => <Option key={index} label={action.label} hint={action.hint?.trim()} recommended={action.recommended} disabled={stuck(action)} onClick={() => pick(action)} />)}
    </div>}
  </RequestCard>
}

export const cards = { send_card: SendCard }
