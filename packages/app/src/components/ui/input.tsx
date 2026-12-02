import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const inputVariants = cva('w-full border border-hair bg-card px-3 py-0 text-ink aria-invalid:border-fail', {
  variants: {
    variant: {
      default: 'h-8 rounded-lg focus:border-[color-mix(in_oklch,var(--ink)_32%,transparent)] focus-visible:outline-none',
      lg: 'h-11 rounded-lg border-mid [transition:border-color_.15s,box-shadow_.15s] focus:border-ink focus:shadow-[0_0_0_3px_var(--hair)] focus:outline-none',
      title: 'h-auto rounded-none border-0 border-b bg-transparent px-0 py-1 text-[18px] font-medium focus:border-b-ink focus:outline-none',
      chip: 'h-7 w-auto rounded-full',
    },
    mono: { true: 'font-mono text-[12px]', false: '' },
  },
  defaultVariants: { variant: 'default', mono: false },
})

export function Input({ className, variant, mono, ...props }: ComponentProps<'input'> & VariantProps<typeof inputVariants>) {
  const technical = mono || props.type === 'password' || props.type === 'url'
  return <input data-slot="input" className={cn(inputVariants({ variant, mono }), className)} {...technical && { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false }} {...props} />
}
