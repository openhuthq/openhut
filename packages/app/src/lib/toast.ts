import { toast } from 'sonner'

export function notice({ title, note, failure = false, passing = false, action }: { title: string; note: string; failure?: boolean; passing?: boolean; action?: { label: string; onClick: () => void } }) {
  const show = failure ? toast.error : toast.info
  show(title, {
    description: note,
    duration: passing ? 8000 : Infinity,
    action: action ?? { label: 'Got it', onClick: () => undefined },
  })
}

export function plainError(message: string): string {
  try {
    const said = (JSON.parse(message) as { error?: { message?: unknown } } | null)?.error?.message
    return typeof said === 'string' ? said : message
  } catch {
    return message
  }
}
