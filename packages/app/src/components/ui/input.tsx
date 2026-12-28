import type { ComponentProps } from 'react'
import { Input as InputPrimitive } from '@base-ui/react/input'
import { CancelCircleIcon, Search01Icon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

const INPUT = 'h-8 w-full min-w-0 rounded-lg border border-input focus-visible:border-mute bg-transparent px-2.5 py-1 text-sm text-ink transition-colors phone:h-11 phone:text-base outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50'

function clear(input: HTMLInputElement | null | undefined) {
  if (!input) return
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.focus()
}

export function Input({ className, mono, ...props }: ComponentProps<'input'> & { mono?: boolean }) {
  const technical = mono || props.type === 'password' || props.type === 'url' || props.type === 'search'
  const input = <InputPrimitive data-slot="input" className={cn(INPUT, mono && 'font-mono phone:font-sans', props.type === 'search' && 'px-8 phone:pr-11 [&::-webkit-search-cancel-button]:appearance-none', className)} {...technical && { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false }} {...props} />
  if (props.type !== 'search') return input
  return <span className="relative flex w-full min-w-0 items-center">
    <Icon icon={Search01Icon} size={16} className="pointer-events-none absolute left-2.5 text-mute" />
    {input}
    {props.value ? <button type="button" aria-label="Clear" className="absolute right-0 grid size-8 phone:size-11 place-items-center border-0 bg-transparent p-0 text-mute" onMouseDown={(event) => event.preventDefault()} onClick={(event) => clear(event.currentTarget.parentElement?.querySelector('input'))}><Icon icon={CancelCircleIcon} size={16} /></button> : null}
  </span>
}
