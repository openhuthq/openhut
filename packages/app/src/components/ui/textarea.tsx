import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const textareaVariants = cva('w-full text-ink outline-none', {
  variants: {
    variant: {
      default: 'flex field-sizing-content min-h-16 rounded-lg border border-input focus:border-ink bg-transparent px-2.5 py-2 text-sm transition-colors placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive phone:text-base',
      editor: 'min-h-0 flex-1 resize-none rounded-none border-0 bg-card p-5 font-mono text-sm leading-[1.7]',
      composer: 'max-h-60 min-h-8 min-w-0 flex-1 resize-none rounded-none border-0 bg-transparent px-0 py-[5px] text-base disabled:cursor-not-allowed',
      plain: 'field-sizing-content min-h-0 resize-none rounded-none border-0 bg-transparent p-0 text-base phone:text-[16px]',
    },
  },
  defaultVariants: { variant: 'default' },
})

export function Textarea({ className, variant, ...props }: ComponentProps<'textarea'> & VariantProps<typeof textareaVariants>) {
  return <textarea data-slot="textarea" className={cn(textareaVariants({ variant }), className)} {...props} />
}
