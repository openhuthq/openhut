import { useEffect, useRef, useState } from 'react'
import { Feedback } from '@/components/feedback'
import { Button, type ButtonVariants } from '@/components/ui/button'
import { PHONE, useMedia } from '@/lib/media'
import { Dialog, DialogDescription, DialogFoot, DialogHead } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { ICONS } from '@/components/icons'
import { copyMarkdown, copyText } from '@/lib/clipboard'

export function useCopy(success = 'Copied') {
  const [manual, setManual] = useState<string>()
  const [copied, setCopied] = useState(false)
  const attempt = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => {
    attempt.current++
    clearTimeout(timer.current)
  }, [])

  const clear = () => {
    attempt.current++
    clearTimeout(timer.current)
    setCopied(false)
    setManual(undefined)
  }
  const copy = async (text: string, put = copyText) => {
    const current = ++attempt.current
    clearTimeout(timer.current)
    setCopied(false)
    const ok = await put(text)
    if (attempt.current !== current) return false
    setManual(ok ? undefined : text)
    setCopied(ok)
    if (ok) timer.current = setTimeout(() => setCopied(false), 2000)
    return ok
  }
  const phone = useMedia(PHONE)
  const title = 'Couldn’t copy'
  const hint = 'Select the text and copy it, or try again.'
  const feedback = manual === undefined
    ? copied && <Feedback message={success} />
    : <Dialog size="confirm" phoneTitle={title} onClose={clear}>
      {phone ? <DialogDescription className="mt-0 px-5">{hint}</DialogDescription> : <DialogHead title={title} subtitle={hint} onClose={clear} />}
      <div className="px-5 py-2">
        <Textarea readOnly aria-label="Text to copy" autoComplete="off" spellCheck={false} value={manual} className="max-h-[35dvh] select-text" onFocus={(event) => event.currentTarget.select()} />
      </div>
      <DialogFoot>
        <Button variant="secondary" onClick={clear}>Done</Button>
        <Button onClick={() => void copy(manual)}>Try again</Button>
      </DialogFoot>
    </Dialog>
  return { copy, clear, copied, feedback }
}

export function CopyButton({ text, label, name, plain = false, markdown = false, variant = 'secondary', size = 'sm', className }: { text: string; label?: string; name?: string; plain?: boolean; markdown?: boolean; className?: string } & ButtonVariants) {
  const { copy, feedback, copied } = useCopy()
  return <>
    <Button variant={variant} size={size} aria-label={name} className={className} onClick={() => void copy(text, markdown ? copyMarkdown : copyText)}>
      <span aria-hidden className="inline-flex w-4 shrink-0 justify-center">{copied ? ICONS.check : !plain && ICONS.copy}</span>
      {label}
    </Button>
    {copied ? <span className="sr-only">{feedback}</span> : feedback}
  </>
}
