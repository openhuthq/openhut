import { PageHeader, DesktopNav } from '@/components/ui/page-header'
import { useState } from 'react'
import { ArrowUpRight01Icon, ViewIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { PHONE, useMedia } from '@/lib/media'
import { PhoneHeader } from '@/components/push-list'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { CopyButton } from '@/components/copy-button'
import { DialogCard } from '@/components/window'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { I } from '@/components/ui/icon'
import { cn } from '@/lib/utils'
import { CardBody, CardFoot, CardHead, ChatCard, type CardTone } from '@/components/chat-card'
import { initialsOf } from '@/lib/format'
import { pretty } from '@openhut/common/threads/json.ts'
import { brandColor, clockOf, payloadOf, statusLabel, toneOf, visibleOn, type Call, type CallCard, type CallRow, type Tone } from '@/lib/webhook-call'

const DOT: Record<Tone, string> = { green: 'bg-pass', red: 'bg-fail', amber: 'bg-wait', grey: 'bg-mute-2' }

function CallIcon({ card, name }: { card: CallCard; name: string }) {
  const color = card.icon && brandColor(card.icon.hex)
  if (!card.icon || !color) return initialsOf({ name })
  return <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden><path d={card.icon.path} fill={visibleOn(color)} /></svg>
}

const TONE: Record<Tone, CardTone> = { green: 'done', red: 'failed', amber: 'needs', grey: 'info' }

function CallHead({ card, name, seen, calls = [] }: { card: CallCard; name: string; seen?: number; calls?: CallRow[] }) {
  const status = [card.status && statusLabel(card.status), card.details, calls.length > 1 ? `${calls.length} calls` : (seen ?? 0) > 1 && `Seen ${seen} times`].filter(Boolean).join(' · ')
  return <CardHead icon={<CallIcon card={card} name={name} />} tone={card.status ? TONE[toneOf(card.status)] : 'info'} title={card.title} status={status} />
}

function CallLine({ row }: { row: CallRow }) {
  return <>
    <span className="flex min-w-0 items-center gap-1.5 text-ink"><span className={cn('size-1.5 shrink-0 rounded-full', DOT[toneOf(row.status)])} />{statusLabel(row.status)}{row.details && ` · ${row.details}`}</span>
    <span className="text-right text-mute tabular-nums">{clockOf(row.at)}{row.seen && row.seen > 1 ? ` · ${row.seen} times` : ''}</span>
  </>
}

export function PayloadButton({ title, text, plain }: { title: string; text: string; plain?: boolean }) {
  const [open, setOpen] = useState(false)
  const phone = useMedia(PHONE)
  const json = pretty(payloadOf(text))
  return <>
    {plain ? <Button variant="link" className="text-inherit underline" onClick={() => setOpen(true)}>Show payload</Button> : <Button variant="quiet" size="sm" onClick={() => setOpen(true)}>Show payload</Button>}
    {open && <DialogCard phoneTitle={title} phoneAction={<CopyButton text={json} label="Copy" />} onClose={() => setOpen(false)} className="max-h-[min(680px,calc(100vh-48px))] w-[640px]">
      {!phone && <PageHeader as={DialogTitle} title={title} trailing={<DesktopNav onClick={() => setOpen(false)} />}
        actions={<CopyButton text={json} label="Copy" />} className="mb-0 px-0" />}
      <pre className="m-0 min-h-0 flex-1 overflow-auto rounded-lg bg-soft p-3 font-mono text-xs whitespace-pre-wrap text-body [overflow-wrap:anywhere]">{json}</pre>
    </DialogCard>}
  </>
}

export function CallCardMessage({ call, card, name, text }: { call: Call; card: CallCard; name: string; text: string }) {
  const rows = call.calls ?? []
  return <ChatCard>
    <CallHead card={card} name={name} seen={call.seen} calls={rows} />
    {rows.length > 1 && <CardBody><div className="grid grid-cols-[minmax(0,1fr)_max-content] items-center gap-x-4 gap-y-1.5">{rows.map((row, index) => <CallLine key={index} row={row} />)}</div></CardBody>}
    <CardFoot>
      {card.link && <Button size="sm" variant="secondary" href={card.link} target="_blank" rel="noreferrer">Open run<I icon={ArrowUpRight01Icon} size={13} className="text-mute" /></Button>}
      <PayloadButton title={`${name} payload`} text={text} />
    </CardFoot>
  </ChatCard>
}

export function PreviewCard({ card, name }: { card: CallCard; name: string }) {
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const trigger = <><I icon={ViewIcon} size={13} />Preview card</>
  const content = <>
    <span className="text-xs text-mute">From the last call</span>
    <div className="-mx-4 -mb-4"><CallHead card={card} name={name} /></div>
  </>
  if (phone) return <>
    <Button variant="ghost" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>{trigger}</Button>
    {open && <Dialog size="full" label="Preview card" onClose={close} className="flex-col">
      <PhoneHeader title="Preview card" label="Preview card" onClose={close} />
      <div className="flex min-h-0 flex-col gap-2 overflow-auto px-4 pb-4 text-sm">{content}</div>
    </Dialog>}
  </>
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="sm" className="-my-1" />}>{trigger}</PopoverTrigger>
    <PopoverContent side="top" align="end" className="gap-2">{content}</PopoverContent>
  </Popover>
}
