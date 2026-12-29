import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { Tooltip } from '@/components/ui/tooltip'
import { I } from '@/components/ui/icon'
import { SETTLE_MS } from '@/lib/hold'
import { PHONE, useMedia } from '@/lib/media'
import { AlertDialog } from '@/components/ui/alert-dialog'
import { Button, type ButtonVariants } from '@/components/ui/button'
import { DialogFoot } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Feedback } from '@/components/feedback'

type Point = { icon: IconSvgElement; text: string }
type Confirmation = { failure?: string; question: string; detail: string; action: string; list?: string[]; points?: Point[]; typed?: string; safe?: boolean; onConfirm: () => unknown }

export function ConfirmButton({ variant = 'destructive-ghost', size, label, disabled, className, children, ...confirmation }: Confirmation & ButtonVariants & {
  label?: string
  className?: string
  disabled?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return <>
    <Button variant={variant} size={size} className={className} title={label} aria-label={label} disabled={disabled} onClick={() => setOpen(true)}>{children}</Button>
    <ConfirmDialog open={open} onOpenChange={setOpen} {...confirmation} />
  </>
}

export function ConfirmDialog({ open, onOpenChange, question, detail, action, list, points, typed, safe, failure, onConfirm }: Confirmation & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const phone = useMedia(PHONE)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const openedAt = useRef(0)
  useEffect(() => {
    openedAt.current = Date.now()
    if (open) return
    setText('')
    setError(undefined)
  }, [open])
  const confirm = () => {
    if (phone && Date.now() - openedAt.current < SETTLE_MS) return
    const done = onConfirm()
    if (!(done instanceof Promise)) return onOpenChange(false)
    setBusy(true)
    setError(undefined)
    done.then(() => onOpenChange(false), (err: unknown) => setError(failure ?? (err instanceof Error ? err.message : String(err)))).finally(() => setBusy(false))
  }
  return <AlertDialog title={question} detail={detail} open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
    {list && <ul className="m-0 flex list-none flex-col gap-2 px-5 pb-4 text-caption text-ink">{list.map((item) => <li key={item} className="flex items-center gap-2"><I icon={Cancel01Icon} size={14} className="shrink-0 text-fail" />{item}</li>)}</ul>}
    {points && <ul className="m-0 mx-5 mb-4 flex list-none flex-col gap-3 rounded-xl bg-soft p-3.5 text-caption text-ink">{points.map((point) => <li key={point.text} className="flex items-center gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-lg bg-card text-body shadow-[0_0_0_1px_var(--hair)]"><I icon={point.icon} size={15} /></span>{point.text}</li>)}</ul>}
    {typed && <label className="flex flex-col gap-1.5 px-5 pb-4 text-caption text-body"><span>Type <span className="font-medium text-ink">{typed}</span> to confirm</span><Input value={text} onChange={(event) => setText(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} autoFocus={!phone} className="phone:h-11" /></label>}
    <Feedback error={error} message={error} className="px-5 pb-4" />
    <DialogFoot>
      <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
      <Button variant={safe ? 'default' : 'destructive'} disabled={busy || (Boolean(typed) && text.trim().toLowerCase() !== typed)} onClick={confirm}>{action}</Button>
    </DialogFoot>
  </AlertDialog>
}

export function ConfirmIcon({ label, icon, danger, disabled, question, action, busy, onConfirm }: { label: string; icon: IconSvgElement; danger?: boolean; disabled?: boolean; question: string; action: string; busy: boolean; onConfirm: (done: () => void) => void }) {
  const { confirming, setConfirming, box } = useConfirming()
  const phone = useMedia(PHONE)
  if (phone) return <ConfirmButton size="icon-sm" variant={danger ? 'destructive-ghost' : 'ghost'} label={label} question={question} detail="" action={action} onConfirm={() => onConfirm(() => {})}><I icon={icon} size={16} /></ConfirmButton>
  if (!confirming) return <Tooltip label={label}><Button size="icon-sm" variant={danger ? 'destructive-ghost' : 'ghost'} aria-label={label} disabled={disabled} onClick={() => setConfirming(true)}><I icon={icon} size={16} /></Button></Tooltip>
  return <ConfirmPills box={box} question={question} action={action} danger={danger} busy={busy} onCancel={() => setConfirming(false)} onConfirm={() => onConfirm(() => setConfirming(false))} />
}

export function ConfirmPills({ box, question, action, danger, busy, onCancel, onConfirm }: { box: RefObject<HTMLDivElement | null>; question: string; action: string; danger?: boolean; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return <div ref={box} role="group" aria-label={question} className="flex min-w-0 animate-grow items-center gap-1.5">
    <span className="min-w-0 truncate text-xs text-mute">{question}</span>
    <Button size="sm" data-cancel variant="secondary" autoFocus onClick={onCancel}>Cancel</Button>
    <Button size="sm" variant={danger ? 'destructive' : 'default'} disabled={busy} onClick={onConfirm}>{action}</Button>
  </div>
}

export function useConfirming() {
  const [confirming, setConfirming] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!confirming) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      setConfirming(false)
    }
    const outside = (event: PointerEvent) => { if (!(event.target instanceof Node && box.current?.contains(event.target))) setConfirming(false) }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('pointerdown', outside, true)
    return () => { window.removeEventListener('keydown', escape, true); window.removeEventListener('pointerdown', outside, true) }
  }, [confirming])
  return { confirming, setConfirming, box }
}
