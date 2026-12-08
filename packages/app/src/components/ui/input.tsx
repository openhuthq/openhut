import type { ComponentProps } from 'react'
import { Input as InputPrimitive } from '@base-ui/react/input'
import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { cn } from '@/lib/utils'

const INPUT = 'h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm text-ink transition-colors phone:text-base outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40'

function clear(input: HTMLInputElement | null | undefined) {
  if (!input) return
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.focus()
}

export function Input({ className, mono, ...props }: ComponentProps<'input'> & { mono?: boolean }) {
  const technical = mono || props.type === 'password' || props.type === 'url' || props.type === 'search'
  const input = <InputPrimitive data-slot="input" className={cn(INPUT, mono && 'font-mono phone:font-sans', props.type === 'search' && 'pr-8 [&::-webkit-search-cancel-button]:appearance-none', className)} {...technical && { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false }} {...props} />
  if (props.type !== 'search') return input
  return <span className="relative flex min-w-0 flex-1 items-center">
    {input}
    {props.value ? <button type="button" aria-label="Clear" className="absolute right-0 grid size-8 place-items-center border-0 bg-transparent p-0 text-mute" onMouseDown={(event) => event.preventDefault()} onClick={(event) => clear(event.currentTarget.parentElement?.querySelector('input'))}><HugeiconsIcon icon={CancelCircleIcon} size={16} strokeWidth={1.6} aria-hidden="true" /></button> : null}
  </span>
}
