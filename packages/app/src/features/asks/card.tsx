import { PHONE, useMedia } from '@/lib/media'
import { remainingText } from './progress.ts'
import { useState, type FormEvent } from 'react'
import * as z from 'zod/mini'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Approve, RequestCard } from '@/components/request-card'
import { CARD_LINK } from '@/components/kit'
import { CARD_SHELL } from '@/components/chat-card'
import { Md } from '@/components/markdown'
import { plainKey } from '@/lib/tool-label'
import { useHold } from '@/lib/hold'
import { cn } from '@/lib/utils'
import { askDetails, type AskExtra, type AskKinds } from '@/lib/asks'
import { useAnswer, useAsks } from '@/lib/queries/asks'

const LONG = 1000
const Field = z.object({ type: z.optional(z.string()), maxLength: z.optional(z.number()), secret: z.optional(z.boolean()), description: z.optional(z.string()) })
const Form = z.object({ properties: z._default(z.record(z.string(), Field), {}) })
type Field = z.infer<typeof Field>

function useChatAsks(agentId: string): Ask[] {
  const { away } = useHold()
  return (useAsks(agentId).data ?? []).filter((each) => !away.includes(each.id))
}

export function AskCards({ agent, ids, kinds }: { agent: Agent; ids: string[]; kinds: AskKinds }) {
  const asks = useChatAsks(agent.id)
  const shown = ids.flatMap((id) => asks.filter((each) => each.id === id))
  return <AskList agent={agent} asks={shown} kinds={kinds} />
}

export function PendingAsks({ agent, threadId, shown, kinds }: { agent: Agent; threadId: string; shown: Set<string>; kinds: AskKinds }) {
  const open = useChatAsks(agent.id).filter((each) => each.status === 'open' && !shown.has(each.id) && (each.threadId ?? agent.id) === threadId)
  if (!open.length) return null
  return <div className="flex w-full flex-col gap-4"><AskList agent={agent} asks={open} kinds={kinds} /></div>
}

function AskList({ agent, asks, kinds }: { agent: Agent; asks: Ask[]; kinds: AskKinds }) {
  const rows = asks.filter((each) => kinds.rows[each.kind])
  const phone = useMedia(PHONE)
  const done = rows.filter((each) => each.status !== 'open').length
  const all = done === rows.length
  const progress = remainingText(rows)
  return <>
    {rows.length > 0 && <div className={cn(all ? 'flex max-w-[560px] min-w-0 flex-col gap-0.5' : cn(CARD_SHELL, 'gap-1 p-2'))} data-checklist>
      {rows.map((ask) => {
        const Row = kinds.rows[ask.kind]
        return Row && <Row key={ask.id} agent={agent} ask={ask} compact={all} />
      })}
      {!all && (!phone || progress) && <p className="m-0 mt-1 border-t border-hair px-2 pt-2.5 pb-1 text-[13px] text-mute">{phone ? progress : <><span className="text-ink">{done} of {rows.length} done</span> · {agent.name} continues when the rest are done</>}</p>}
    </div>}
    {asks.filter((each) => !kinds.rows[each.kind]).map((ask) => <OneAsk key={ask.id} agent={agent} ask={ask} kinds={kinds} />)}
  </>
}

export function OneAsk({ agent, ask, kinds }: { agent: Agent; ask: Ask; kinds: AskKinds }) {
  const Row = kinds.rows[ask.kind]
  const phone = useMedia(PHONE)
  const Card = ask.kind === 'add_secret' && !phone ? undefined : kinds.cards[ask.kind]
  if (Row) return <Row agent={agent} ask={ask} compact={false} />
  return Card ? <Card agent={agent} ask={ask} /> : <AskCard agent={agent} ask={ask} extra={kinds.extras[ask.kind]} />
}

function AskCard({ agent, ask, extra: Extra }: { agent: Agent; ask: Ask; extra: AskExtra | undefined }) {
  const answer = useAnswer(agent.id)
  const [editing, setEditing] = useState(false)
  const fields = Object.entries(z.safeParse(Form, ask.form ?? {}).data?.properties ?? {})
  const details = askDetails({ input: ask.input, fields: fields.map(([name]) => name) })
  const approve = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const given = Object.fromEntries(fields.flatMap(([name, field]): [string, unknown][] => {
      if (field.type === 'boolean') return [[name, form.get(name) === 'on']]
      const value = String(form.get(name) ?? '')
      return value ? [[name, value]] : []
    }))
    answer.mutate({ id: ask.id, verb: 'approvals', body: fields.length ? { answer: given } : {} })
  }
  const formId = `ask-${ask.id}`
  const folded = fields.some(([, field]) => isLong(field))
  return <RequestCard agent={agent} change={ask} error={answer.error?.message} title={ask.title}
    actions={<><Approve type="submit" form={formId} disabled={answer.isPending} />{folded && !editing && <Button type="button" variant="bare" className={CARD_LINK} onClick={() => setEditing(true)}>Edit</Button>}</>}>
    {details.length > 0 && <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">{details.flatMap(([key, value]) => flat(key, value)).map(([key, value]) => <div key={key} className="contents">
      <dt className="text-mute">{plainKey(key)}</dt>
      <dd className="m-0 max-h-48 overflow-y-auto text-ink [overflow-wrap:anywhere]"><Md text={value} compact /></dd>
    </div>)}</dl>}
    {Extra && <Extra agent={agent} ask={ask} />}
    {ask.status === 'open' && (agent.canEdit || ask.anyone) && <form id={formId} className="flex flex-col gap-2" onSubmit={approve}>
      {fields.filter(([name]) => !folded || name in ask.input).map(([name, field]) => <div key={name} className={folded && !editing ? 'hidden' : 'contents'}><FormField name={name} field={field} value={ask.input[name]} /></div>)}
    </form>}
  </RequestCard>
}

function FormField({ name, field, value }: { name: string; field: Field; value: unknown }) {
  const label = field.description ?? plainKey(name)
  const given = typeof value === 'string' ? value : undefined
  if (field.type === 'boolean') return <label className="flex items-center gap-2 text-[13px] text-ink"><Switch name={name} defaultChecked={value === true} aria-label={label} />{label}</label>
  if (isLong(field)) return <label className="flex flex-col gap-1 text-[13px] text-mute">{label}<Textarea name={name} aria-label={label} defaultValue={given} maxLength={field.maxLength} className="min-h-40" /></label>
  return <label className="flex flex-col gap-1 text-[13px] text-mute">{label}<Input name={name} aria-label={label} type={field.secret ? 'password' : 'text'} autoComplete="off" required={field.secret} defaultValue={field.secret ? undefined : given} maxLength={field.maxLength} placeholder={field.secret ? `Paste the ${label.toLowerCase()}` : undefined} /></label>
}

function isLong(field: Field): boolean {
  return (field.maxLength ?? 0) > LONG && !field.secret
}

function flat(key: string, value: unknown): [string, string][] {
  if (value && typeof value === 'object' && !Array.isArray(value)) return Object.entries(value).flatMap(([inner, each]) => flat(`${key}.${inner}`, each))
  if (typeof value === 'boolean') return [[key, value ? 'Yes' : 'No']]
  if (Array.isArray(value)) return [[key, value.length ? value.join(', ') : 'None']]
  return [[key, String(value)]]
}
