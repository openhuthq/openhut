import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const CELLS = [0, 1, 2, 3, 4, 5]
const digitsOf = (text: string) => text.replace(/\D/g, '').slice(0, CELLS.length)

export function CodeField({ label, failed, busy, onFull }: { label: string; failed: boolean; busy: boolean; onFull: (code: string) => void }) {
  const [code, setCode] = useState('')
  const refused = failed && !busy
  const wrong = refused && !code
  useEffect(() => { if (refused) setCode('') }, [refused])
  return <div data-moves className={cn('group relative h-14', wrong && 'animate-shake')}>
    <Input name="code" aria-label={label} aria-invalid={wrong || undefined} autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} readOnly={busy}
      className="absolute inset-0 !h-full !border-transparent !bg-transparent text-transparent caret-transparent selection:bg-transparent"
      onChange={(event) => {
        const next = digitsOf(event.currentTarget.value)
        setCode(next)
        if (next.length < CELLS.length || next === code) return
        onFull(next)
      }} />
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 grid grid-cols-6 gap-2 transition-opacity', busy && 'opacity-50')}>
      {CELLS.map((at) => <span key={at} className={cn('grid place-items-center rounded-xl border border-input bg-card text-xl font-semibold transition-colors', at === Math.min(code.length, 5) && !busy && 'group-focus-within:border-2 group-focus-within:border-primary dark:group-focus-within:border-ink', wrong && '!border !border-fail')}>{code[at]}</span>)}
    </div>
  </div>
}
