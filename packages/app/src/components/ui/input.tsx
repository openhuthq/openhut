import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { cn } from '@/lib/utils'

export const inputVariants = cva('w-full border border-hair bg-card px-3 py-0 text-ink aria-invalid:border-fail', {
  variants: {
    variant: {
      default: 'h-8 rounded-lg focus:border-[color-mix(in_oklch,var(--ink)_24%,transparent)] focus-visible:outline-none',
      lg: 'h-11 rounded-lg border-mid [transition:border-color_.15s,box-shadow_.15s] focus:border-ink focus:shadow-[0_0_0_3px_var(--hair)] focus:outline-none phone:focus:border-[color-mix(in_oklch,var(--ink)_22%,transparent)] phone:focus:shadow-none',
      title: 'h-auto rounded-none border-0 border-b bg-transparent px-0 py-1 text-[18px] font-medium focus:border-b-ink focus:outline-none',
      chip: 'h-7 w-auto rounded-full',
    },
    mono: { true: 'font-mono text-[12px] phone:font-sans phone:text-[16px]', false: '' },
  },
  defaultVariants: { variant: 'default', mono: false },
})

function clear(input: HTMLInputElement | null | undefined) {
  if (!input) return
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.focus()
}

export function Input({ className, variant, mono, ...props }: ComponentProps<'input'> & VariantProps<typeof inputVariants>) {
  const technical = mono || props.type === 'password' || props.type === 'url' || props.type === 'search'
  const input = <input data-slot="input" className={cn(inputVariants({ variant, mono }), props.type === 'search' && 'pr-8 [&::-webkit-search-cancel-button]:appearance-none', className)} {...technical && { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false }} {...props} />
  if (props.type !== 'search') return input
  return <span className="relative flex min-w-0 flex-1 items-center">
    {input}
    {props.value ? <button type="button" aria-label="Clear" className="absolute right-0 grid size-8 place-items-center border-0 bg-transparent p-0 text-mute" onMouseDown={(event) => event.preventDefault()} onClick={(event) => clear(event.currentTarget.parentElement?.querySelector('input'))}><HugeiconsIcon icon={CancelCircleIcon} size={16} strokeWidth={1.6} aria-hidden="true" /></button> : null}
  </span>
}
