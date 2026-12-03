import { toast as sonner } from 'sonner'
import { PHONE } from './media.ts'

const SHOWN_MS = 2500
let last: string | number | undefined

function one(id: string | number, ms = SHOWN_MS) {
  if (typeof matchMedia === 'undefined' || !matchMedia(PHONE).matches) return
  if (last !== undefined && last !== id) sonner.dismiss(last)
  last = id
  setTimeout(() => sonner.dismiss(id), ms)
}

/** A success toast: a short outcome as the title, and an optional line that says what to do next. */
export function toast(title: string, note?: string) {
  one(sonner.success(title, note ? { description: note } : { className: 'toast-pill' }))
}

/** Takes one argument on purpose: it is passed straight as `onError`, whose second argument is the mutation’s variables. */
export function toastError(error: Error) {
  one(sonner.error(plainError(error.message)), 4000)
}

const UNDO_MS = 8000

export function toastUndo({ title, onUndo }: { title: string; onUndo: () => void }) {
  one(sonner(title, { duration: UNDO_MS, action: { label: 'Undo', onClick: onUndo } }), UNDO_MS)
}

export function toastFailed(title: string, note?: string) {
  one(sonner.error(title, { description: note }), 4000)
}

export function plainError(message: string): string {
  try {
    const said = (JSON.parse(message) as { error?: { message?: unknown } } | null)?.error?.message
    return typeof said === 'string' ? said : message
  } catch {
    return message
  }
}
