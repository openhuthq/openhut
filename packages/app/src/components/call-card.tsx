import { PageHeader, DesktopNav } from '@/components/page-header'
import { useState, type ReactNode } from 'react'
import { ArrowUpRight01Icon, ViewIcon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { PHONE, useMedia } from '@/lib/media'
import { PhoneHeader } from '@/components/push-list'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { CopyButton } from '@/components/copy-button'
import { DialogCard } from '@/components/kit'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { I } from '@/components/kit'
import { cn } from '@/lib/utils'
import { CARD_SHELL } from '@/components/chat-card'
import { initialsOf } from '@/lib/format'
import { brandColor, clockOf, payloadOf, pretty, statusLabel, tileOf, toneOf, type Call, type CallCard, type CallRow, type Tone } from '@/lib/webhook-call'

const TONE: Record<Tone, string> = {
  green: 'bg-tone-green-subtle text-tone-green',
  red: 'bg-tone-red-subtle text-tone-red',
  amber: 'bg-tone-amber-subtle text-tone-amber',
  grey: 'bg-soft text-mute',
}

const DOT: Record<Tone, string> = { green: 'bg-tone-green', red: 'bg-tone-red', amber: 'bg-tone-amber', grey: 'bg-mute-2' }

function Pill({ tone = 'grey', dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', TONE[tone])}>
    {dot && <span className="size-1.5 rounded-full bg-current" />}{children}
  </span>
}

function Tile({ card, name }: { card: CallCard; name: string }) {
  const color = card.icon && brandColor(card.icon.hex)
  if (!card.icon || !color) return <span className="grid size-[30px] place-items-center rounded-lg bg-soft text-xs font-semibold text-body" aria-hidden>{initialsOf({ name })}</span>
  return <span className="grid size-[30px] place-items-center rounded-lg" style={{ background: tileOf(color) }} aria-hidden>
    <svg viewBox="0 0 24 24" width={17} height={17}><path d={card.icon.path} fill={color} /></svg>
  </span>
}

export function CallCardBody({ card, name, seen, calls, children }: { card: CallCard; name: string; seen?: number; calls?: CallRow[]; children?: ReactNode }) {
  const many = calls && calls.length > 1 ? calls : undefined
  return <div className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3">
    <Tile card={card} name={name} />
    <div className="grid min-w-0 gap-1">
      <div className="flex min-h-[30px] items-center gap-2">
        <span className="min-w-0 flex-1 text-sm font-semibold text-ink [overflow-wrap:anywhere]">{card.title}</span>
        {many && <Pill>{many.length} calls</Pill>}
        {!many && (seen ?? 0) > 1 && <Pill>Seen {seen}×</Pill>}
        {card.status && <Pill tone={toneOf(card.status)} dot>{statusLabel(card.status)}</Pill>}
      </div>
      {card.details && <span className="text-[13px] text-mute [overflow-wrap:anywhere]">{card.details}</span>}
      {many && <div className="mt-1.5 grid w-fit grid-cols-[max-content_max-content_max-content] items-center gap-x-4 gap-y-1 border-l border-hair pl-2.5 text-[13px]">
        {many.map((row, index) => <CallLine key={index} row={row} />)}
      </div>}
      {children}
    </div>
  </div>
}

function CallLine({ row }: { row: CallRow }) {
  const tone = toneOf(row.status)
  return <>
    <span className="flex min-w-0 items-center gap-1.5 text-ink"><span className={cn('size-1.5 shrink-0 rounded-full', DOT[tone])} />{statusLabel(row.status)}{row.details && ` · ${row.details}`}</span>
    <span className="text-mute tabular-nums">{clockOf(row.at)}</span>
    <span>{row.seen && row.seen > 1 ? <Pill>Seen {row.seen}×</Pill> : null}</span>
  </>
}

export function PayloadButton({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false)
  const phone = useMedia(PHONE)
  const json = pretty(payloadOf(text))
  return <>
    <Button type="button" variant="bare" className="h-auto cursor-pointer p-0 text-sm text-mute underline underline-offset-2 hover:text-ink" onClick={() => setOpen(true)}>Show payload</Button>
    {open && <DialogCard phoneTitle={title} phoneAction={<CopyButton text={json} label="Copy" />} onClose={() => setOpen(false)} className="max-h-[min(680px,calc(100vh-48px))] w-[640px]">
      {!phone && <PageHeader as={DialogTitle} title={title} trailing={<DesktopNav onClick={() => setOpen(false)} />}
        actions={<CopyButton text={json} label="Copy" />} className="mb-0 px-0" />}
      <pre className="m-0 min-h-0 flex-1 overflow-auto rounded-lg bg-soft p-3 font-mono text-xs whitespace-pre-wrap text-body [overflow-wrap:anywhere]">{json}</pre>
    </DialogCard>}
  </>
}

export function CallCardMessage({ call, card, name, text }: { call: Call; card: CallCard; name: string; text: string }) {
  return <div className={cn(CARD_SHELL, 'w-fit max-w-[440px] min-w-[280px] px-3.5 py-3 text-sm')}>
    <CallCardBody card={card} name={name} seen={call.seen} calls={call.calls}>
      <span className="mt-1 flex flex-wrap items-center gap-x-3">
        {card.link && <a href={card.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-sm text-mute underline underline-offset-2 hover:text-ink">Open run<I icon={ArrowUpRight01Icon} size={12} /></a>}
        <PayloadButton title={`${name} payload`} text={text} />
      </span>
    </CallCardBody>
  </div>
}

export function PreviewCard({ card, name }: { card: CallCard; name: string }) {
  const phone = useMedia(PHONE)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const trigger = <><I icon={ViewIcon} size={13} />Preview card</>
  const content = <>
    <span className="text-xs text-mute">From the last call</span>
    <CallCardBody card={card} name={name} />
  </>
  if (phone) return <>
    <Button type="button" variant="ghost" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>{trigger}</Button>
    {open && <Dialog size="full" nested label="Preview card" onClose={close} className="flex-col">
      <PhoneHeader title="Preview card" label="Preview card" onClose={close} />
      <div className="flex min-h-0 flex-col gap-2 overflow-auto px-4 pb-4 text-sm">{content}</div>
    </Dialog>}
  </>
  return <Popover>
    <PopoverTrigger render={<Button type="button" variant="ghost" size="sm" className="-my-1 shrink-0 text-body data-popup-open:bg-soft data-popup-open:text-ink" />}>{trigger}</PopoverTrigger>
    <PopoverContent side="top" align="end" className="gap-2">{content}</PopoverContent>
  </Popover>
}
